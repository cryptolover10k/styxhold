// Auditor agent: signed evidence pack per decision (server-side only).
// Each pack hash-chains its records (request -> decision -> release) and is
// signed with Ed25519. The verify view recomputes the chain and checks the
// signature, so any later edit to the pack is detectable.
//
// Honest limit: in this demo the signing key is generated per server process
// (or supplied via STYXHOLD_SIGNING_KEY_JWK) and the public key travels
// inside the pack. That proves the pack has not been altered since signing;
// it does not by itself prove WHO signed it. Production would pin the public
// key to the company's identity (e.g. published on its domain).

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import type { Decision, PaymentRequest, ReleaseRecord } from "./types";

export interface EvidenceRecord {
  seq: number;
  type: "request" | "decision" | "release";
  payload: Record<string, unknown>;
  prevHash: string;
  hash: string;
}

export interface EvidencePack {
  version: 1;
  product: "Styxhold";
  synthetic: true;
  createdAt: string;
  requestId: string;
  records: EvidenceRecord[];
  packHash: string;
  publicKeyJwk: Record<string, unknown>;
  signature: string; // base64
}

export interface VerifyResult {
  ok: boolean;
  chainOk: boolean;
  signatureOk: boolean;
  problems: string[];
}

/**
 * Deterministic JSON: sorted keys at every level. Depth-capped: a pack
 * payload nested thousands of levels deep (stress test, 2026-12-26) must
 * fail verification cleanly, not overflow the stack.
 */
export function canonical(value: unknown, depth = 0): string {
  if (depth > 32) throw new Error("value nested too deeply");
  if (value === null || typeof value !== "object") {
    const s = JSON.stringify(value);
    return s === undefined ? "null" : s;
  }
  if (Array.isArray(value))
    return "[" + value.map((v) => canonical(v, depth + 1)).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return (
    "{" +
    entries
      .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v, depth + 1))
      .join(",") +
    "}"
  );
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

let cachedKeys: { privateKey: KeyObject; publicKey: KeyObject } | null = null;

function signingKeys() {
  if (cachedKeys) return cachedKeys;
  const envJwk = process.env.STYXHOLD_SIGNING_KEY_JWK;
  if (envJwk) {
    try {
      const privateKey = createPrivateKey({
        key: JSON.parse(envJwk),
        format: "jwk",
      });
      cachedKeys = { privateKey, publicKey: createPublicKey(privateKey) };
      return cachedKeys;
    } catch {
      // A malformed env key must not take the evidence endpoint down with
      // 500s; fall back to an ephemeral per-process key (the documented
      // demo behaviour) rather than failing every pack.
    }
  }
  cachedKeys = generateKeyPairSync("ed25519");
  return cachedKeys;
}

export function createEvidencePack(
  request: PaymentRequest,
  decision: Decision,
  releaseRecord?: ReleaseRecord,
): EvidencePack {
  const payloads: { type: EvidenceRecord["type"]; payload: Record<string, unknown> }[] = [
    {
      type: "request",
      payload: {
        id: request.id,
        vendorName: request.vendorName,
        invoiceNo: request.invoiceNo,
        amount: request.amount,
        currency: request.currency,
        payToAccountLast4: request.payToAccount.slice(-4),
        senderEmail: request.senderEmail,
        requester: request.requester,
        receivedAt: request.receivedAt,
      },
    },
    {
      type: "decision",
      payload: {
        status: decision.status,
        holdReasons: decision.holdReasons,
        flags: decision.flags,
        checks: decision.checks.map((c) => ({
          rule: c.rule,
          status: c.status,
          detail: c.detail,
        })),
        evaluatedAt: decision.evaluatedAt,
      },
    },
  ];
  if (releaseRecord) {
    payloads.push({ type: "release", payload: { ...releaseRecord } });
  }

  const records: EvidenceRecord[] = [];
  let prevHash = "GENESIS";
  payloads.forEach((p, i) => {
    const hash = sha256(prevHash + canonical({ seq: i, type: p.type, payload: p.payload }));
    records.push({ seq: i, type: p.type, payload: p.payload, prevHash, hash });
    prevHash = hash;
  });

  const packHash = prevHash;
  const { privateKey, publicKey } = signingKeys();
  const meta = {
    version: 1 as const,
    product: "Styxhold" as const,
    synthetic: true as const,
    createdAt: new Date().toISOString(),
    requestId: request.id,
    packHash,
  };
  // Sign the metadata together with the chain head, so editing createdAt,
  // requestId or the synthetic label after signing also breaks verification.
  const signature = cryptoSign(
    null,
    Buffer.from(canonical(meta)),
    privateKey,
  ).toString("base64");
  return {
    ...meta,
    records,
    publicKeyJwk: publicKey.export({ format: "jwk" }) as Record<string, unknown>,
    signature,
  };
}

/**
 * Verify a pack. Defensive by design: the pack is attacker-controlled JSON,
 * so wrong-typed records, null entries, oversized record lists and deeply
 * nested payloads must report problems, never throw (stress test
 * 2026-12-26: records="hello" and records=[null,null] crashed the route
 * with 500s, and 20,000 records amplified into a 3.8MB problems response).
 */
export function verifyEvidencePack(pack: EvidencePack): VerifyResult {
  const problems: string[] = [];
  const fail = (chainOk: boolean, signatureOk: boolean): VerifyResult => ({
    ok: false,
    chainOk,
    signatureOk,
    problems: problems.slice(0, 20),
  });
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) {
    problems.push("Evidence pack is malformed.");
    return fail(false, false);
  }
  const expectedTypes = ["request", "decision", "release"];
  if (
    !Array.isArray(pack.records) ||
    pack.records.length < 2 ||
    pack.records.length > 3
  ) {
    problems.push(
      "Evidence pack must contain request and decision records (plus release when present).",
    );
    return fail(false, false);
  }

  let prevHash = "GENESIS";
  let chainOk = true;
  pack.records.forEach((record, i) => {
    if (
      !record ||
      typeof record !== "object" ||
      record.seq !== i ||
      record.type !== expectedTypes[i] ||
      typeof record.prevHash !== "string" ||
      typeof record.hash !== "string" ||
      !record.payload ||
      typeof record.payload !== "object" ||
      Array.isArray(record.payload)
    ) {
      chainOk = false;
      problems.push(`Record ${i} is malformed, out of order, or of the wrong type.`);
    }
  });
  if (chainOk) {
    for (const record of pack.records) {
      if (record.prevHash !== prevHash) {
        chainOk = false;
        problems.push(`Record ${record.seq} (${record.type}) does not link to the previous record.`);
      }
      let recomputed = "";
      try {
        recomputed = sha256(
          record.prevHash +
            canonical({ seq: record.seq, type: record.type, payload: record.payload }),
        );
      } catch {
        chainOk = false;
        problems.push(`Record ${record.seq} (${record.type}) payload is malformed.`);
      }
      if (recomputed && recomputed !== record.hash) {
        chainOk = false;
        problems.push(`Record ${record.seq} (${record.type}) hash mismatch — contents were altered after signing.`);
      }
      prevHash = record.hash;
    }
    if (pack.packHash !== prevHash) {
      chainOk = false;
      problems.push("Pack hash does not match the final record hash.");
    }
  }

  let signatureOk = false;
  try {
    if (
      typeof pack.signature !== "string" ||
      pack.signature.length > 512 ||
      !pack.publicKeyJwk ||
      typeof pack.publicKeyJwk !== "object"
    ) {
      throw new Error("malformed signature or key");
    }
    const publicKey = createPublicKey({
      key: pack.publicKeyJwk as never,
      format: "jwk",
    });
    signatureOk = cryptoVerify(
      null,
      Buffer.from(
        canonical({
          version: pack.version,
          product: pack.product,
          synthetic: pack.synthetic,
          createdAt: pack.createdAt,
          requestId: pack.requestId,
          packHash: pack.packHash,
        }),
      ),
      publicKey,
      Buffer.from(pack.signature, "base64"),
    );
    if (!signatureOk) problems.push("Ed25519 signature does not verify against the pack metadata and hash.");
  } catch {
    problems.push("Could not verify signature (malformed public key or signature).");
  }

  return {
    ok: chainOk && signatureOk,
    chainOk,
    signatureOk,
    problems: problems.slice(0, 20),
  };
}
