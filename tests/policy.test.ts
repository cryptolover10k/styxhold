import { describe, expect, it } from "vitest";
import { defaultContext, PEOPLE, QUEUE } from "../lib/data";
import { evaluate, release } from "../lib/policy";
import { runAttackSuite } from "../lib/adversary";
import { parseDeterministic } from "../lib/intake";
import { createEvidencePack, verifyEvidencePack } from "../lib/evidence";

const byId = (id: string) => QUEUE.find((r) => r.id === id)!;
const ctx = () => defaultContext();

describe("seeded queue decisions", () => {
  it("approves a clean invoice", () => {
    const d = evaluate(byId("req-001"), ctx());
    expect(d.status).toBe("approved");
    expect(d.holdReasons).toEqual([]);
  });

  it("holds a bank-detail change and generates a callback script to the number on file", () => {
    const d = evaluate(byId("req-002"), ctx());
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Bank details vs vendor master");
    expect(d.callbackScript).toContain("+234 800 000 0202"); // number on file
    expect(d.flags).toContain("Urgency / secrecy language");
  });

  it("holds a duplicate of a paid invoice", () => {
    const d = evaluate(byId("req-003"), ctx());
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Duplicate check");
  });

  it("holds an amount mismatch against the PO", () => {
    const d = evaluate(byId("req-004"), ctx());
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Three-way match · amount");
  });

  it("holds a new vendor with no PO", () => {
    const d = evaluate(byId("req-005"), ctx());
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Vendor master");
    expect(d.callbackScript).toContain("independent channel");
  });

  it("approves a clean small invoice", () => {
    expect(evaluate(byId("req-006"), ctx()).status).toBe("approved");
  });
});

describe("release and separation of duties", () => {
  const req = byId("req-002"); // requester: Adaeze
  const decision = evaluate(req, ctx());

  it("releases after callback verification + a different second approver", () => {
    const r = release(req, decision, PEOPLE[1], PEOPLE[2]);
    expect(r.ok).toBe(true);
  });

  it("refuses when the same person verifies and approves", () => {
    const r = release(req, decision, PEOPLE[1], PEOPLE[1]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Separation of duties");
  });

  it("refuses when the requester verifies or approves", () => {
    expect(release(req, decision, PEOPLE[0], PEOPLE[2]).ok).toBe(false);
    expect(release(req, decision, PEOPLE[1], PEOPLE[0]).ok).toBe(false);
  });

  it("refuses release without both people", () => {
    expect(release(req, decision, "", PEOPLE[2]).ok).toBe(false);
    expect(release(req, decision, PEOPLE[1], "").ok).toBe(false);
  });
});

describe("adversary suite (measured, not hardcoded)", () => {
  const suite = runAttackSuite();

  it("runs every attack and control through the real engine", () => {
    expect(suite.attacksTotal).toBe(12);
    expect(suite.controlsTotal).toBe(3);
  });

  it("blocks every attack", () => {
    const leaked = suite.results.filter((r) => r.kind === "attack" && r.actual !== "held");
    expect(leaked).toEqual([]);
    expect(suite.attacksBlocked).toBe(suite.attacksTotal);
  });

  it("does not falsely hold legitimate controls", () => {
    expect(suite.falseHolds).toBe(0);
    expect(suite.controlsPassed).toBe(suite.controlsTotal);
  });
});

describe("intake deterministic parser (no keys needed)", () => {
  it("extracts fields from a pasted bank-change email and the desk holds it", () => {
    const raw = [
      "From: accounts@northgate-logistics.example",
      "Subject: Invoice INV-5520 — December freight",
      "",
      "Please pay invoice INV-5520, amount NGN 6,200,000, PO-1042, delivery note DN-882.",
      "We changed banks — new account number 0444999888. This is urgent.",
    ].join("\n");
    const { request, parser } = parseDeterministic(raw, "req-pasted");
    expect(parser).toBe("deterministic");
    expect(request.vendorName).toBe("Northgate Logistics");
    expect(request.invoiceNo).toBe("INV-5520");
    expect(request.amount).toBe(6200000);
    expect(request.payToAccount).toBe("0444999888");
    const d = evaluate(request, ctx());
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Bank details vs vendor master");
  });
});

describe("auditor evidence pack", () => {
  it("signs a pack that verifies, and detects tampering", () => {
    const req = byId("req-002");
    const decision = evaluate(req, ctx());
    const pack = createEvidencePack(req, decision);
    expect(verifyEvidencePack(pack).ok).toBe(true);

    const tampered = structuredClone(pack);
    (tampered.records[0].payload as { amount: number }).amount = 1;
    const result = verifyEvidencePack(tampered);
    expect(result.ok).toBe(false);
    expect(result.chainOk).toBe(false);
  });

  it("includes the release record in the chain when present", () => {
    const req = byId("req-002");
    const decision = evaluate(req, ctx());
    const rel = release(req, decision, PEOPLE[1], PEOPLE[2]);
    if (!rel.ok) throw new Error("release should succeed");
    const pack = createEvidencePack(req, decision, rel.record);
    expect(pack.records.map((r) => r.type)).toEqual(["request", "decision", "release"]);
    expect(verifyEvidencePack(pack).ok).toBe(true);
  });
});
