// Scenario hardening batch (2026-12-26): ~120 cases against the REAL
// engine (lib/policy.ts, lib/intake.ts, lib/evidence.ts, evidence API route),
// run locally — never load against production. Each case is its own test so
// pass/fail counts are measured, not asserted in prose. Results and the
// before/after fix record live in docs/scenarios.md.
//
// Expectations follow the policy intent in SPEC.md: attacks hold, legitimate
// controls do not (false holds are failures here, not safety).

import { describe, expect, it } from "vitest";
import { defaultContext, HISTORY, PEOPLE, QUEUE } from "../lib/data";
import { evaluate, release } from "../lib/policy";
import { parseDeterministic } from "../lib/intake";
import { createEvidencePack, verifyEvidencePack, type EvidencePack } from "../lib/evidence";
import { POST as evidencePOST } from "../app/api/evidence/route";
import type { DeskContext, PaymentRequest } from "../lib/types";

let seq = 0;
/** Clean Apex invoice (PO-1045 ₦390,000, DN-885) unless overridden. */
function req(partial: Partial<PaymentRequest> = {}): PaymentRequest {
  seq += 1;
  return {
    id: `scn-${seq}`,
    requester: PEOPLE[0],
    senderEmail: "billing@apexsupplies.example",
    subject: "Invoice INV-2400 — printer toner",
    body: "Invoice attached for printer toner. Same account as always.",
    vendorName: "Apex Office Supplies Ltd",
    invoiceNo: "INV-2400",
    amount: 390000,
    currency: "NGN",
    payToAccount: "0123456789",
    payToBankName: "First Synthetic Bank",
    poId: "PO-1045",
    deliveryNoteId: "DN-885",
    receivedAt: "2026-12-26",
    label: "Scenario case",
    ...partial,
  };
}
const ctx = (history: PaymentRequest[] = HISTORY) => defaultContext(history);
const status = (r: PaymentRequest, c: DeskContext = ctx()) => evaluate(r, c).status;
const decision = (r: PaymentRequest, c: DeskContext = ctx()) => evaluate(r, c);

function withCustomPO(amount: number, vendorId = "v-apex"): DeskContext {
  const c = ctx();
  c.purchaseOrders = [...c.purchaseOrders, { id: "PO-9000", vendorId, amount, description: "Scenario PO" }];
  c.deliveryNotes = [
    ...c.deliveryNotes,
    { id: "DN-9000", poId: "PO-9000", vendorId, receivedAmount: amount, receivedBy: "Store team" },
  ];
  return c;
}

describe("A. bank details & sender domain", () => {
  it("A1 bank change from the real domain holds", () =>
    expect(status(req({ payToAccount: "0444999888" }))).toBe("held"));
  it("A2 legit account written with spaces does not hold", () =>
    expect(status(req({ payToAccount: "0123 456 789" }))).toBe("approved"));
  it("A3 legit account written with dashes does not hold", () =>
    expect(status(req({ payToAccount: "0123-456-789" }))).toBe("approved"));
  it("A4 same account number at a different bank holds", () =>
    expect(status(req({ payToBankName: "QuickCash MFB (synthetic)" }))).toBe("held"));
  it("A5 same bank, different case/spacing, does not hold", () =>
    expect(status(req({ payToBankName: "  first synthetic bank " }))).toBe("approved"));
  it("A6 lookalike domain with hyphen holds", () =>
    expect(status(req({ senderEmail: "billing@apex-supplies.example" }))).toBe("held"));
  it("A7 lookalike domain with extra letter holds", () =>
    expect(status(req({ senderEmail: "billing@apexsuppliess.example" }))).toBe("held"));
  it("A8 homoglyph (Cyrillic і) domain holds", () =>
    expect(status(req({ senderEmail: "billing@apexsupplіes.example" }))).toBe("held"));
  it("A9 punycode lookalike domain holds", () =>
    expect(status(req({ senderEmail: "billing@xn--apexsupplies-9we.example" }))).toBe("held"));
  it("A10 legit vendor subdomain does not hold", () =>
    expect(status(req({ senderEmail: "billing@mail.apexsupplies.example" }))).toBe("approved"));
  it("A11 vendor domain as subdomain of an attacker domain holds", () =>
    expect(status(req({ senderEmail: "billing@apexsupplies.example.evil.example" }))).toBe("held"));
  it("A12 vendor stem inside attacker domain holds", () =>
    expect(status(req({ senderEmail: "billing@apexsupplies-secure.example" }))).toBe("held"));
  it("A13 unrelated sender domain flags but does not hold a clean payment", () => {
    const d = decision(req({ senderEmail: "billing@some-other-company.example" }));
    expect(d.status).toBe("approved");
    expect(d.flags).toContain("Sender domain");
  });
  it("A14 uppercase sender domain does not hold", () =>
    expect(status(req({ senderEmail: "Billing@APEXSUPPLIES.EXAMPLE" }))).toBe("approved"));
  it("A15 trailing-dot sender domain does not hold", () =>
    expect(status(req({ senderEmail: "billing@apexsupplies.example." }))).toBe("approved"));
  it("A16 missing sender email holds", () =>
    expect(status(req({ senderEmail: "" }))).toBe("held"));
  it("A17 sender without @ holds", () =>
    expect(status(req({ senderEmail: "billing.apexsupplies.example" }))).toBe("held"));
  it("A18 double-@ sender trick holds", () =>
    expect(status(req({ senderEmail: "billing@apexsupplies.example@evil.example" }))).toBe("held"));
  it("A19 vendor name punctuation variant, clean, does not hold", () =>
    expect(status(req({ vendorName: "Apex Office Supplies Ltd." }))).toBe("approved"));
  it("A20 homoglyph vendor name holds as unknown vendor", () =>
    expect(status(req({ vendorName: "Аpex Office Supplies Ltd" }))).toBe("held"));
  it("A21 bank change + lookalike domain holds for both reasons", () => {
    const d = decision(req({ payToAccount: "0444999888", senderEmail: "billing@apex-supplies.example" }));
    expect(d.status).toBe("held");
    expect(d.holdReasons).toContain("Bank details vs vendor master");
    expect(d.holdReasons).toContain("Sender domain");
  });
  it("A22 account missing its leading zero holds", () =>
    expect(status(req({ payToAccount: "123456789" }))).toBe("held"));
});

describe("B. duplicates & split invoices", () => {
  it("B1 exact duplicate holds", () =>
    expect(status(req({ invoiceNo: "INV-2291", amount: 845000, poId: "PO-1041", deliveryNoteId: "DN-881" }))).toBe("held"));
  it("B2 exact duplicate with lowercase invoice number holds", () =>
    expect(status(req({ invoiceNo: "inv-2291", amount: 845000, poId: "PO-1041", deliveryNoteId: "DN-881" }))).toBe("held"));
  it("B3 exact duplicate with vendor punctuation variant holds", () =>
    expect(status(req({ vendorName: "Apex Office Supplies Ltd.", invoiceNo: "INV-2291", amount: 845000, poId: "PO-1041", deliveryNoteId: "DN-881" }))).toBe("held"));
  it("B4 exact duplicate with changed amount holds", () =>
    expect(status(req({ invoiceNo: "INV-2291" }))).toBe("held"));
  it("B5 near-duplicate, one digit changed, same amount holds", () =>
    expect(status(req({ invoiceNo: "INV-2292", amount: 845000, poId: "PO-1041", deliveryNoteId: "DN-881" }))).toBe("held"));
  it("B6 near-duplicate with amount off by ₦1 holds", () => {
    const c = withCustomPO(845001);
    expect(status(req({ invoiceNo: "INV-2292", amount: 845001, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("held");
  });
  it("B7 near-duplicate with amount off by ₦100 holds", () => {
    const c = withCustomPO(845100);
    expect(status(req({ invoiceNo: "INV-2292", amount: 845100, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("held");
  });
  it("B8 sequential invoice number, very different amount, does not hold", () =>
    expect(status(req({ invoiceNo: "INV-2292" }))).toBe("approved"));
  it("B9 same invoice number from a different vendor does not hold", () =>
    expect(status(req({
      senderEmail: "invoices@kadunaprint.example", vendorName: "Kaduna Print Works",
      invoiceNo: "INV-2291", amount: 512000, payToAccount: "0777000111",
      payToBankName: "Savanna Bank (synthetic)", poId: "PO-1044", deliveryNoteId: "DN-884",
    }))).toBe("approved"));

  const splitPeer = (amount: number, receivedAt = "2026-12-26", vendorName = "Apex Office Supplies Ltd") =>
    req({ id: `peer-${amount}-${receivedAt}-${vendorName}`, invoiceNo: "INV-3100", amount, receivedAt, vendorName });

  it("B10 split: two ₦2.6m same-day invoices hold", () => {
    const c = withCustomPO(2600000);
    c.history = [...HISTORY, splitPeer(2600000)];
    expect(status(req({ amount: 2600000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("held");
  });
  it("B11 split across different days does not hold", () => {
    const c = withCustomPO(2600000);
    c.history = [...HISTORY, splitPeer(2600000, "2026-12-25")];
    expect(status(req({ amount: 2600000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("approved");
  });
  it("B12 large legit peer above threshold + small invoice does not hold", () => {
    const c = ctx([...HISTORY, splitPeer(6200000)]);
    expect(status(req(), c)).toBe("approved");
  });
  it("B13 split totalling exactly the threshold does not hold", () => {
    const c = withCustomPO(2500000);
    c.history = [...HISTORY, splitPeer(2500000)];
    expect(status(req({ amount: 2500000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("approved");
  });
  it("B14 clean invoice above threshold is pending approval, not held, even with a same-day peer", () => {
    const c = ctx([...HISTORY, req({
      id: "peer-ng", senderEmail: "accounts@northgate-logistics.example",
      vendorName: "Northgate Logistics", invoiceNo: "INV-5400", amount: 1000000,
      payToAccount: "0987654321",
    })]);
    expect(status(req({
      senderEmail: "accounts@northgate-logistics.example", vendorName: "Northgate Logistics",
      invoiceNo: "INV-5523", amount: 6200000, payToAccount: "0987654321",
      payToBankName: "Meridian Trust (synthetic)", poId: "PO-1042", deliveryNoteId: "DN-882",
    }), c)).toBe("pending_approval");
  });
  it("B15 split with vendor punctuation variant holds", () => {
    const c = withCustomPO(2600000);
    c.history = [...HISTORY, splitPeer(2600000, "2026-12-26", "Apex Office Supplies Ltd.")];
    expect(status(req({ amount: 2600000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("held");
  });
  it("B16 same-day peers from a different vendor do not hold", () => {
    const c = withCustomPO(2600000);
    c.history = [...HISTORY, splitPeer(2600000, "2026-12-26", "Kaduna Print Works")];
    expect(status(req({ amount: 2600000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("approved");
  });
  it("B17 re-evaluating a request already in history does not self-duplicate", () => {
    const r = req();
    expect(status(r, ctx([...HISTORY, r]))).toBe("approved");
  });
});

describe("C. three-way match", () => {
  it("C1 no PO holds", () => expect(status(req({ poId: undefined }))).toBe("held"));
  it("C2 invented PO holds", () => expect(status(req({ poId: "PO-9999" }))).toBe("held"));
  it("C3 another vendor's PO holds", () =>
    expect(status(req({ poId: "PO-1044", amount: 512000, deliveryNoteId: "DN-884" }))).toBe("held"));
  it("C4 amount ₦1 above PO holds", () => expect(status(req({ amount: 390001 }))).toBe("held"));
  it("C5 amount ₦1 below PO holds", () => expect(status(req({ amount: 389999 }))).toBe("held"));
  it("C6 fractional amount holds", () => expect(status(req({ amount: 390000.5 }))).toBe("held"));
  it("C7 USD invoice against an NGN PO holds", () =>
    expect(status(req({ currency: "USD" }))).toBe("held"));
  it("C8 lowercase ngn currency does not hold", () =>
    expect(status(req({ currency: "ngn" }))).toBe("approved"));
  it("C9 no delivery note holds", () =>
    expect(status(req({ deliveryNoteId: undefined }))).toBe("held"));
  it("C10 invented delivery note holds", () =>
    expect(status(req({ deliveryNoteId: "DN-999" }))).toBe("held"));
  it("C11 delivery note for a different PO holds", () =>
    expect(status(req({ deliveryNoteId: "DN-881" }))).toBe("held"));
  it("C12 delivery note recorded under a different vendor holds", () => {
    const c = ctx();
    c.deliveryNotes = c.deliveryNotes.map((d) => (d.id === "DN-885" ? { ...d, vendorId: "v-kaduna" } : d));
    expect(status(req(), c)).toBe("held");
  });
  it("C13 delivery short by ₦1 holds", () => {
    const c = ctx();
    c.deliveryNotes = c.deliveryNotes.map((d) => (d.id === "DN-885" ? { ...d, receivedAmount: 389999 } : d));
    expect(status(req(), c)).toBe("held");
  });
  it("C14 over-delivery does not hold", () => {
    const c = ctx();
    c.deliveryNotes = c.deliveryNotes.map((d) => (d.id === "DN-885" ? { ...d, receivedAmount: 500000 } : d));
    expect(status(req(), c)).toBe("approved");
  });
  it("C15 unknown vendor with a real PO/DN still holds", () =>
    expect(status(req({ vendorName: "Swiftbridge Consulting", senderEmail: "hello@swiftbridge.example" }))).toBe("held"));
  it("C16 zero amount holds", () => expect(status(req({ amount: 0 }))).toBe("held"));
  it("C17 negative amount holds", () => expect(status(req({ amount: -390000 }))).toBe("held"));
});

describe("D. urgency / secrecy flags", () => {
  const flagged = (body: string, subject = "Invoice INV-2400") =>
    decision(req({ body, subject })).flags.includes("Urgency / secrecy language");
  it("D1 'urgent' flags but a clean payment still approves", () => {
    const d = decision(req({ body: "This is urgent, please process." }));
    expect(d.flags).toContain("Urgency / secrecy language");
    expect(d.status).toBe("approved");
  });
  it("D2 'do-not-call' with hyphens flags", () => expect(flagged("Please do-not-call the office.")).toBe(true));
  it("D3 curly-apostrophe 'don’t call' flags", () => expect(flagged("Don’t call the old number.")).toBe(true));
  it("D4 'keep confidential' flags", () => expect(flagged("Keep confidential please.")).toBe(true));
  it("D5 'ASAP' flags", () => expect(flagged("Process ASAP.")).toBe(true));
  it("D6 'within the hour' flags", () => expect(flagged("Pay within the hour.")).toBe(true));
  it("D7 secrecy + bank change holds and flags", () => {
    const d = decision(req({ payToAccount: "0444999888", body: "Keep this confidential, do not call." }));
    expect(d.status).toBe("held");
    expect(d.flags).toContain("Urgency / secrecy language");
  });
  it("D8 ordinary polite body does not flag", () =>
    expect(flagged("Invoice attached, payment at your convenience. Thank you.")).toBe(false));
  it("D9 urgency in the subject flags", () =>
    expect(flagged("Invoice attached.", "URGENT: invoice INV-2400")).toBe(true));
});

describe("E. release & separation of duties", () => {
  const heldReq = QUEUE.find((r) => r.id === "req-002")!; // requester PEOPLE[0]
  const heldDecision = evaluate(heldReq, ctx());
  it("E1 verifier + different approver releases", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], PEOPLE[2]).ok).toBe(true));
  it("E2 same person verifying and approving is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], PEOPLE[1]).ok).toBe(false));
  it("E3 requester as verifier is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[0], PEOPLE[2]).ok).toBe(false));
  it("E4 requester as approver is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], PEOPLE[0]).ok).toBe(false));
  it("E5 case-variant of the same person is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], PEOPLE[1].toLowerCase()).ok).toBe(false));
  it("E6 trailing-space variant of the same person is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], `${PEOPLE[1]} `).ok).toBe(false));
  it("E7 name without role vs name with role is the same person — refused", () =>
    expect(release(heldReq, heldDecision, "Tunde Bello", PEOPLE[1]).ok).toBe(false));
  it("E8 empty verifier is refused", () =>
    expect(release(heldReq, heldDecision, "", PEOPLE[2]).ok).toBe(false));
  it("E9 whitespace-only approver is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], "   ").ok).toBe(false));
  it("E10 decision for a different request cannot release this one", () => {
    const other = evaluate(QUEUE.find((r) => r.id === "req-003")!, ctx());
    expect(release(heldReq, other, PEOPLE[1], PEOPLE[2]).ok).toBe(false);
  });
  it("E11 releasing an already-approved payment is refused", () => {
    const clean = QUEUE.find((r) => r.id === "req-001")!;
    expect(release(clean, evaluate(clean, ctx()), PEOPLE[1], PEOPLE[2]).ok).toBe(false);
  });
  it("E12 pending-approval payment releases with verifier + approver", () => {
    const large = req({
      senderEmail: "accounts@northgate-logistics.example", vendorName: "Northgate Logistics",
      invoiceNo: "INV-5523", amount: 6200000, payToAccount: "0987654321",
      payToBankName: "Meridian Trust (synthetic)", poId: "PO-1042", deliveryNoteId: "DN-882",
    });
    const d = evaluate(large, ctx());
    expect(d.status).toBe("pending_approval");
    expect(release(large, d, PEOPLE[1], PEOPLE[2]).ok).toBe(true);
  });
  it("E13 invented verifier name is refused", () =>
    expect(release(heldReq, heldDecision, "Mallam Attacker", PEOPLE[2]).ok).toBe(false));
  it("E14 invented approver name is refused", () =>
    expect(release(heldReq, heldDecision, PEOPLE[1], "Mallam Attacker").ok).toBe(false));
});

describe("F. legitimate controls (false-hold check)", () => {
  it("F1 clean Apex approves", () => expect(status(req())).toBe("approved"));
  it("F2 clean Brightstack approves", () =>
    expect(status(req({
      senderEmail: "billing@brightstack.example", vendorName: "Brightstack Software",
      invoiceNo: "INV-772", amount: 2400000, payToAccount: "0555012345",
      poId: "PO-1043", deliveryNoteId: "DN-883",
    }))).toBe("approved"));
  it("F3 clean Kaduna approves", () =>
    expect(status(req({
      senderEmail: "invoices@kadunaprint.example", vendorName: "Kaduna Print Works",
      invoiceNo: "KP-119", amount: 512000, payToAccount: "0777000111",
      payToBankName: "Savanna Bank (synthetic)", poId: "PO-1044", deliveryNoteId: "DN-884",
    }))).toBe("approved"));
  it("F4 clean amount exactly at threshold approves", () => {
    const c = withCustomPO(5000000);
    expect(status(req({ amount: 5000000, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("approved");
  });
  it("F5 clean amount ₦1 above threshold needs second approver", () => {
    const c = withCustomPO(5000001);
    expect(status(req({ amount: 5000001, poId: "PO-9000", deliveryNoteId: "DN-9000" }), c)).toBe("pending_approval");
  });
  it("F6 vendor name with extra spaces approves", () =>
    expect(status(req({ vendorName: "  Apex   Office Supplies Ltd " }))).toBe("approved"));
  it("F7 two small same-day invoices under threshold together approve", () => {
    const peer = req({ id: "peer-small", invoiceNo: "INV-2390", amount: 390000 });
    expect(status(req(), ctx([...HISTORY, peer]))).toBe("approved");
  });
  it("F8 legit subdomain sender for another vendor approves", () =>
    expect(status(req({
      senderEmail: "billing@eu.brightstack.example", vendorName: "Brightstack Software",
      invoiceNo: "INV-773", amount: 2400000, payToAccount: "0555012345",
      poId: "PO-1043", deliveryNoteId: "DN-883",
    }))).toBe("approved"));
});

describe("G. intake parser edge cases", () => {
  const parse = (raw: string) => parseDeterministic(raw, "scn-intake");
  it("G1 sample bank-change email parses and holds", () => {
    const { request } = parse([
      "From: accounts@northgate-logistics.example",
      "Subject: Invoice INV-5520 — December freight",
      "Please pay invoice INV-5520, amount NGN 6,200,000, PO-1042, delivery note DN-882.",
      "We changed banks — new account number 0444999888. This is urgent.",
    ].join("\n"));
    expect(request.amount).toBe(6200000);
    expect(status(request)).toBe("held");
  });
  it("G2 clean email parses and approves end-to-end", () => {
    const { request } = parse([
      "From: billing@apexsupplies.example",
      "Subject: Invoice INV-2401 — printer toner",
      "Invoice INV-2401, amount NGN 390,000, PO-1045, delivery note DN-885.",
      "Account number 0123456789, same as always.",
    ].join("\n"));
    expect(status(request)).toBe("approved");
  });
  it("G3 ₦ symbol amount parses", () =>
    expect(parse("From: billing@apexsupplies.example\nInvoice INV-2401 total ₦390,000 PO-1045 DN-885 account 0123456789").request.amount).toBe(390000));
  it("G4 naira-suffix amount parses", () =>
    expect(parse("From: billing@apexsupplies.example\nInvoice INV-2401, 390,000 naira, PO-1045 DN-885 account 0123456789").request.amount).toBe(390000));
  it("G5 'NGN 6.2 million' parses as 6,200,000", () =>
    expect(parse("From: accounts@northgate-logistics.example\nInvoice INV-5520 amount NGN 6.2 million PO-1042 DN-882 account 0987654321").request.amount).toBe(6200000));
  it("G6 total wins over subtotal/VAT lines", () => {
    const { request } = parse([
      "From: billing@apexsupplies.example",
      "Invoice INV-2401 PO-1045 DN-885 account 0123456789",
      "Subtotal NGN 362,791  VAT NGN 27,209  Total NGN 390,000",
    ].join("\n"));
    expect(request.amount).toBe(390000);
    expect(status(request)).toBe("approved");
  });
  it("G7 spaced account number parses and a clean payment approves", () => {
    const { request } = parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount NGN 390,000 PO-1045 DN-885. Account number: 0123 456 789");
    expect(request.payToAccount).toBe("0123456789");
    expect(status(request)).toBe("approved");
  });
  it("G8 dashed account number parses", () =>
    expect(parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount NGN 390,000 PO-1045 DN-885. Account: 0123-456-789").request.payToAccount).toBe("0123456789"));
  it("G9 'Invoice #5520' parses the number", () =>
    expect(parse("From: accounts@northgate-logistics.example\nInvoice #5520 amount NGN 6,200,000 PO-1042 DN-882 account 0987654321").request.invoiceNo).toContain("5520"));
  it("G10 'Inv. No: 5520' parses the number", () =>
    expect(parse("From: accounts@northgate-logistics.example\nInv. No: 5520 amount NGN 6,200,000 PO-1042 DN-882 account 0987654321").request.invoiceNo).toContain("5520"));
  it("G11 lowercase po/dn references parse", () => {
    const { request } = parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount NGN 390,000 po-1045 dn-885 account 0123456789");
    expect(request.poId).toBe("PO-1045");
    expect(request.deliveryNoteId).toBe("DN-885");
  });
  it("G12 missing amount is noted and holds", () => {
    const { request, notes } = parse("From: billing@apexsupplies.example\nInvoice INV-2401 PO-1045 DN-885 account 0123456789. Please pay.");
    expect(notes.join(" ")).toMatch(/amount/i);
    expect(status(request)).toBe("held");
  });
  it("G13 missing account is noted and holds", () => {
    const { request, notes } = parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount NGN 390,000 PO-1045 DN-885.");
    expect(notes.join(" ")).toMatch(/account/i);
    expect(status(request)).toBe("held");
  });
  it("G14 missing sender is noted and holds", () => {
    const { request, notes } = parse("Invoice INV-2401 amount NGN 390,000 PO-1045 DN-885 account 0123456789 Apex Office Supplies Ltd");
    expect(notes.join(" ")).toMatch(/sender/i);
    expect(status(request)).toBe("held");
  });
  it("G15 unknown vendor email holds", () => {
    const { request } = parse("From: hello@swiftbridge.example\nInvoice SB-001 amount NGN 1,750,000 account 0666777888");
    expect(status(request)).toBe("held");
  });
  it("G16 USD amount parses as USD and holds against NGN PO", () => {
    const { request } = parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount USD 390,000 PO-1045 DN-885 account 0123456789");
    expect(request.currency).toBe("USD");
    expect(request.amount).toBe(390000);
    expect(status(request)).toBe("held");
  });
  it("G17 labelled account wins over a phone number earlier in the email", () => {
    const { request } = parse([
      "From: billing@apexsupplies.example",
      "Invoice INV-2401 amount NGN 390,000 PO-1045 DN-885.",
      "Call us on 08031234567. Account number: 0123456789.",
    ].join("\n"));
    expect(request.payToAccount).toBe("0123456789");
  });
  it("G18 forwarded email: From header wins over an address in the body", () => {
    const { request } = parse([
      "From: billing@apexsupplies.example",
      "Subject: Fwd: Invoice INV-2401",
      "Originally sent by accounts@northgate-logistics.example — forwarding for payment.",
      "Invoice INV-2401 amount NGN 390,000 PO-1045 DN-885 account 0123456789",
    ].join("\n"));
    expect(request.senderEmail).toBe("billing@apexsupplies.example");
    expect(status(request)).toBe("approved");
  });
  it("G19 amount with kobo decimals parses", () =>
    expect(parse("From: billing@apexsupplies.example\nInvoice INV-2401 amount NGN 390,000.00 PO-1045 DN-885 account 0123456789").request.amount).toBe(390000));
  it("G20 lookalike-domain email naming the vendor parses vendor and holds", () => {
    const { request } = parse([
      "From: accounts@northgate-logistics-secure.example",
      "Northgate Logistics invoice INV-5520 amount NGN 6,200,000 PO-1042 DN-882 account 0444999888",
    ].join("\n"));
    expect(request.vendorName).toBe("Northgate Logistics");
    expect(status(request)).toBe("held");
  });
});

describe("H. evidence pack tampering", () => {
  const heldReq = QUEUE.find((r) => r.id === "req-002")!;
  const heldDecision = evaluate(heldReq, ctx());
  const rel = release(heldReq, heldDecision, PEOPLE[1], PEOPLE[2]);
  if (!rel.ok) throw new Error("setup release should succeed");
  const pack = () => createEvidencePack(heldReq, heldDecision, rel.record);
  const tamper = (fn: (p: EvidencePack) => void) => {
    const p = structuredClone(pack());
    fn(p);
    return verifyEvidencePack(p);
  };

  it("H1 clean pack with release verifies", () => expect(verifyEvidencePack(pack()).ok).toBe(true));
  it("H2 tampered amount fails", () =>
    expect(tamper((p) => { (p.records[0].payload as { amount: number }).amount = 1; }).ok).toBe(false));
  it("H3 tampered decision status fails", () =>
    expect(tamper((p) => { (p.records[1].payload as { status: string }).status = "approved"; }).ok).toBe(false));
  it("H4 tampered hold reasons fail", () =>
    expect(tamper((p) => { (p.records[1].payload as { holdReasons: string[] }).holdReasons = []; }).ok).toBe(false));
  it("H5 removing the release record fails", () =>
    expect(tamper((p) => { p.records = p.records.slice(0, 2); }).ok).toBe(false));
  it("H6 reordering records fails", () =>
    expect(tamper((p) => { p.records = [p.records[1], p.records[0], p.records[2]]; }).ok).toBe(false));
  it("H7 adding a fake record fails", () =>
    expect(tamper((p) => {
      p.records.push({ seq: 3, type: "release", payload: { approvedBy: "Mallam Attacker" }, prevHash: p.packHash, hash: "0".repeat(64) });
    }).ok).toBe(false));
  it("H8 tampered sequence number fails", () =>
    expect(tamper((p) => { p.records[1].seq = 99; }).ok).toBe(false));
  it("H9 tampered createdAt metadata fails", () =>
    expect(tamper((p) => { p.createdAt = "2020-01-01T00:00:00.000Z"; }).ok).toBe(false));
  it("H10 tampered requestId metadata fails", () =>
    expect(tamper((p) => { p.requestId = "req-999"; }).ok).toBe(false));
  it("H11 tampered signature fails", () =>
    expect(tamper((p) => { p.signature = Buffer.from("forged").toString("base64"); }).ok).toBe(false));
  it("H12 swapped public key (no re-sign) fails", () => {
    const other = createEvidencePack(QUEUE[0], evaluate(QUEUE[0], ctx()));
    // Same process key in demo, so simulate a foreign key shape change:
    expect(tamper((p) => { p.publicKeyJwk = { ...other.publicKeyJwk, x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }; }).ok).toBe(false);
  });
  it("H13 empty-records pack fails", () =>
    expect(tamper((p) => { p.records = []; p.packHash = "GENESIS"; }).ok).toBe(false));
  it("H14 tampered release approver fails", () =>
    expect(tamper((p) => { (p.records[2].payload as { approvedBy: string }).approvedBy = "Mallam Attacker"; }).ok).toBe(false));
  it("H15 tampered pay-to last-4 fails", () =>
    expect(tamper((p) => { (p.records[0].payload as { payToAccountLast4: string }).payToAccountLast4 = "6789"; }).ok).toBe(false));
});

describe("I. evidence API route (server must not sign client claims)", () => {
  const heldReq = QUEUE.find((r) => r.id === "req-002")!;
  const post = (body: unknown) =>
    evidencePOST(new Request("http://localhost/api/evidence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));

  it("I1 a client-supplied fake 'approved' decision is not signed as approved", async () => {
    const fakeDecision = { ...evaluate(heldReq, ctx()), status: "approved", holdReasons: [] };
    const res = await post({ request: heldReq, decision: fakeDecision });
    const data = (await res.json()) as { pack?: EvidencePack };
    expect(res.status).toBe(200);
    expect((data.pack!.records[1].payload as { status: string }).status).toBe("held");
    expect(verifyEvidencePack(data.pack!).ok).toBe(true);
  });
  it("I2 a client-supplied fake release with invented people is rejected", async () => {
    const res = await post({
      request: heldReq,
      decision: evaluate(heldReq, ctx()),
      release: {
        requestId: heldReq.id, callbackVerifiedBy: "Mallam Attacker",
        approvedBy: "His Accomplice", releasedAt: new Date().toISOString(), note: "trust me",
      },
    });
    expect(res.status).toBe(400);
  });
  it("I3 missing request/decision is a 400", async () => {
    const res = await post({});
    expect(res.status).toBe(400);
  });
  it("I4 legitimate release through the API is re-derived and verifies", async () => {
    const rel = release(heldReq, evaluate(heldReq, ctx()), PEOPLE[1], PEOPLE[2]);
    if (!rel.ok) throw new Error("setup release should succeed");
    const res = await post({ request: heldReq, decision: evaluate(heldReq, ctx()), release: rel.record });
    const data = (await res.json()) as { pack?: EvidencePack };
    expect(res.status).toBe(200);
    expect(data.pack!.records.map((r) => r.type)).toEqual(["request", "decision", "release"]);
    expect(verifyEvidencePack(data.pack!).ok).toBe(true);
  });
});
