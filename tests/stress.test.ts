// Stress-test regressions (2026-12-26): every case here failed against the
// production build before the fix — mostly 500s on wrong-typed API input,
// unbounded bodies, and an Infinity amount that crashed the client.
// Record: docs/stress-test.md. All data synthetic.

import { describe, expect, it } from "vitest";
import { defaultContext, formatMoney, PEOPLE, QUEUE } from "../lib/data";
import { evaluate, release } from "../lib/policy";
import { parseDeterministic } from "../lib/intake";
import {
  createEvidencePack,
  verifyEvidencePack,
  type EvidencePack,
} from "../lib/evidence";
import { POST as intakePOST } from "../app/api/intake/route";
import { POST as evidencePOST } from "../app/api/evidence/route";
import { POST as verifyPOST } from "../app/api/evidence/verify/route";
import type { PaymentRequest } from "../lib/types";

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const heldReq: PaymentRequest = QUEUE[1]; // Northgate bank-change case
const heldDecision = () => evaluate(heldReq, defaultContext());
const validPack = (): EvidencePack =>
  createEvidencePack(heldReq, heldDecision());

describe("intake route abuse", () => {
  it("raw as number/object/array is a 400, not a 500", async () => {
    for (const raw of [123, { a: 1 }, ["x"], null]) {
      const res = await post(intakePOST, { raw });
      expect(res.status).toBe(400);
    }
  });
  it("oversized body is a 413 before parsing", async () => {
    const res = await post(intakePOST, { raw: "x".repeat(200_000) });
    expect(res.status).toBe(413);
  });
  it("invalid JSON is a 400 with an error message", async () => {
    const res = await post(intakePOST, "{not json");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeTruthy();
  });
  it("parallel pastes get unique request ids", async () => {
    const email =
      "From: a@northgate-logistics.example\nSubject: Invoice INV-5520\nNGN 6,200,000 PO-1042 DN-882 account 0444999888";
    const ids = await Promise.all(
      Array.from({ length: 25 }, async () => {
        const res = await post(intakePOST, { raw: email });
        return (await res.json()).request.id as string;
      }),
    );
    expect(new Set(ids).size).toBe(25);
  });
});

describe("amount overflow", () => {
  it("a 400-digit amount parses as unparsed (0) and holds, never Infinity", () => {
    const raw = `From: a@northgate-logistics.example\nSubject: Invoice INV-1\nAmount NGN ${"9".repeat(400)} PO-1042 DN-882 account 0444999888`;
    const { request } = parseDeterministic(raw, "t-overflow");
    expect(Number.isFinite(request.amount)).toBe(true);
    expect(request.amount).toBe(0);
    expect(evaluate(request, defaultContext()).status).toBe("held");
  });
  it("formatMoney never crashes on non-finite amounts", () => {
    expect(formatMoney(Infinity)).toContain("—");
    expect(formatMoney(NaN)).toContain("—");
    expect(formatMoney(null as unknown as number)).toContain("—");
  });
  it("long vendor names from pasted mail are capped", () => {
    const raw = `Vendor: ${"A".repeat(5000)}\nFrom: x@y.example\nInvoice INV-2 amount NGN 100 account 0123456789`;
    expect(parseDeterministic(raw, "t-long").request.vendorName.length).toBeLessThanOrEqual(200);
  });
});

describe("evidence route abuse", () => {
  it("missing or numeric currency is a 400, not a 500", async () => {
    const noCurrency = { ...heldReq } as Record<string, unknown>;
    delete noCurrency.currency;
    expect((await post(evidencePOST, { request: noCurrency, decision: {} })).status).toBe(400);
    expect(
      (await post(evidencePOST, { request: { ...heldReq, currency: 123 }, decision: {} })).status,
    ).toBe(400);
  });
  it("Infinity amount (1e999) is refused, not signed", async () => {
    const body = JSON.stringify({ request: heldReq, decision: {} }).replace(
      "6200000",
      "1e999",
    );
    expect((await post(evidencePOST, body)).status).toBe(400);
  });
  it("kilometre-long fields are refused, not echoed into a pack", async () => {
    const res = await post(evidencePOST, {
      request: { ...heldReq, vendorName: "A".repeat(100_000) },
      decision: {},
    });
    expect(res.status).toBe(400);
  });
  it("numeric release verifier is a 400, not a 500", async () => {
    const res = await post(evidencePOST, {
      request: heldReq,
      decision: {},
      release: { callbackVerifiedBy: 123, approvedBy: PEOPLE[2] },
    });
    expect(res.status).toBe(400);
  });
  it("release() itself tolerates non-string people", () => {
    const r = release(
      heldReq,
      heldDecision(),
      123 as unknown as string,
      PEOPLE[2],
    );
    expect(r.ok).toBe(false);
  });
  it("oversized evidence body is a 413", async () => {
    const res = await post(evidencePOST, {
      request: { ...heldReq, body: "x".repeat(500_000) },
      decision: {},
    });
    expect(res.status).toBe(413);
  });
});

describe("verify route / pack abuse", () => {
  it("wrong-typed records report problems instead of throwing", () => {
    for (const records of ["hello", { a: 1 }, [null, null], [{}, {}], []]) {
      const result = verifyEvidencePack({
        ...validPack(),
        records,
      } as unknown as EvidencePack);
      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
      expect(result.problems.length).toBeLessThanOrEqual(20);
    }
  });
  it("20,000 records are refused without response amplification", async () => {
    const pack = {
      ...validPack(),
      records: Array.from({ length: 20_000 }, (_, i) => ({
        seq: i, type: "request", payload: { a: i }, prevHash: "x", hash: "y",
      })),
    };
    const res = await post(verifyPOST, { pack });
    // Refused at the body cap (413) before any per-record work happens.
    expect(res.status).toBe(413);
    const text = await res.text();
    expect(text.length).toBeLessThan(2000);
  });
  it("deeply nested payload fails cleanly, no stack overflow", () => {
    let nested: Record<string, unknown> = { a: 1 };
    for (let i = 0; i < 5000; i++) nested = { a: nested };
    const pack = validPack();
    pack.records[0].payload = nested;
    const result = verifyEvidencePack(pack);
    expect(result.ok).toBe(false);
  });
  it("oversized signature / wrong-typed key fail cleanly", () => {
    expect(
      verifyEvidencePack({ ...validPack(), signature: "A".repeat(100_000) }).ok,
    ).toBe(false);
    expect(
      verifyEvidencePack({
        ...validPack(),
        publicKeyJwk: "nope",
      } as unknown as EvidencePack).ok,
    ).toBe(false);
  });
  it("a genuine pack still verifies", () => {
    expect(verifyEvidencePack(validPack()).ok).toBe(true);
  });
});
