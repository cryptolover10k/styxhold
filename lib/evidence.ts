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

/** Deterministic JSON: sorted keys at every level. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return (
    "{" +
    entries.map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") +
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
    const privateKey = createPrivateKey({
      key: JSON.parse(envJwk),
      format: "jwk",
    });
    cachedKeys = { privateKey, publicKey: createPublicKey(privateKey) };
  } else {
    cachedKeys = generateKeyPairSync("ed25519");
  }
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

export function verifyEvidencePack(pack: EvidencePack): VerifyResult {
  const problems: string[] = [];
  let prevHash = "GENESIS";
  let chainOk = true;
  const expectedTypes = ["request", "decision", "release"];
  if (!Array.isArray(pack.records) || pack.records.length < 2 || pack.records.length > 3) {
    chainOk = false;
    problems.push("Evidence pack must contain request and decision records (plus release when present).");
  }
  (pack.records ?? []).forEach((record, i) => {
    if (record.seq !== i || record.type !== expectedTypes[i]) {
      chainOk = false;
      problems.push(`Record ${i} is out of order or of the wrong type.`);
    }
  });
  for (const record of pack.records ?? []) {
    if (record.prevHash !== prevHash) {
      chainOk = false;
      problems.push(`Record ${record.seq} (${record.type}) does not link to the previous record.`);
    }
    const recomputed = sha256(
      record.prevHash +
        canonical({ seq: record.seq, type: record.type, payload: record.payload }),
    );
    if (recomputed !== record.hash) {
      chainOk = false;
      problems.push(`Record ${record.seq} (${record.type}) hash mismatch — contents were altered after signing.`);
    }
    prevHash = record.hash;
  }
  if (pack.packHash !== prevHash) {
    chainOk = false;
    problems.push("Pack hash does not match the final record hash.");
  }

  let signatureOk = false;
  try {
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

  return { ok: chainOk && signatureOk, chainOk, signatureOk, problems };
}
