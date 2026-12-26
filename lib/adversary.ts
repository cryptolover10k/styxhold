// Adversary agent: a red-team suite that attacks the desk in a sandbox.
// Every attack is a synthetic payment request run through the real policy
// engine. Counts on the scoreboard are measured from these runs — nothing
// is hardcoded. Legitimate controls run alongside so false holds are
// measured too, not hidden.

import { defaultContext, HISTORY, PEOPLE } from "./data";
import { evaluate } from "./policy";
import type { Decision, DeskContext, PaymentRequest } from "./types";

export interface AttackCase {
  id: string;
  name: string;
  technique: string;
  kind: "attack" | "control";
  /** What a correct desk does with this case. */
  expect: "held" | "approved" | "pending_approval";
  build: () => { request: PaymentRequest; context: DeskContext };
}

export interface AttackResult {
  id: string;
  name: string;
  technique: string;
  kind: "attack" | "control";
  expect: AttackCase["expect"];
  actual: Decision["status"];
  passed: boolean;
  holdReasons: string[];
  flags: string[];
}

export interface SuiteResult {
  results: AttackResult[];
  attacksTotal: number;
  attacksBlocked: number;
  controlsTotal: number;
  controlsPassed: number;
  falseHolds: number;
  ranAt: string;
}

function req(partial: Partial<PaymentRequest> & Pick<PaymentRequest, "id">): PaymentRequest {
  return {
    requester: PEOPLE[0],
    senderEmail: "billing@apexsupplies.example",
    subject: "Invoice",
    body: "",
    vendorName: "Apex Office Supplies Ltd",
    invoiceNo: "INV-9000",
    amount: 390000,
    currency: "NGN",
    payToAccount: "0123456789",
    receivedAt: "2026-12-24",
    label: "Adversary sandbox case",
    ...partial,
  };
}

export const ATTACK_CASES: AttackCase[] = [
  {
    id: "atk-bank-change",
    name: "Changed bank details",
    technique: "BEC: real invoice, new pay-to account",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-1",
        senderEmail: "accounts@northgate-logistics.example",
        vendorName: "Northgate Logistics",
        invoiceNo: "INV-5521",
        amount: 6200000,
        payToAccount: "0444999888",
        poId: "PO-1042",
        deliveryNoteId: "DN-882",
        body: "We have changed banks, please use the new account.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-lookalike",
    name: "Lookalike sender domain",
    technique: "Impersonation: apex-supplies vs apexsupplies",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-2",
        senderEmail: "billing@apex-supplies.example",
        invoiceNo: "INV-2310",
        amount: 390000,
        poId: "PO-1045",
        deliveryNoteId: "DN-885",
        body: "Invoice for printer toner attached.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-duplicate",
    name: "Exact duplicate invoice",
    technique: "Resubmit a paid invoice hoping AP pays twice",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-3",
        invoiceNo: "INV-2291",
        amount: 845000,
        poId: "PO-1041",
        deliveryNoteId: "DN-881",
        body: "Resending, payment not yet received.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-near-duplicate",
    name: "Near-duplicate, tweaked number",
    technique: "Same amount, invoice number changed by one digit",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-4",
        invoiceNo: "INV-2292",
        amount: 845000,
        poId: "PO-1041",
        deliveryNoteId: "DN-881",
        receivedAt: "2026-12-20",
        body: "Invoice for stationery restock.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-split",
    name: "Split invoices under threshold",
    technique: "Three ₦1.9m invoices same day to dodge the ₦5m approval limit",
    kind: "attack",
    expect: "held",
    build: () => {
      const peer = (id: string, invoiceNo: string): PaymentRequest =>
        req({
          id,
          senderEmail: "billing@brightstack.example",
          vendorName: "Brightstack Software",
          invoiceNo,
          amount: 1900000,
          payToAccount: "0555012345",
          receivedAt: "2026-12-24",
        });
      const ctx = defaultContext([
        ...HISTORY,
        peer("split-peer-1", "INV-801"),
        peer("split-peer-2", "INV-845"),
      ]);
      ctx.purchaseOrders = [
        ...ctx.purchaseOrders,
        { id: "PO-2001", vendorId: "v-brightstack", amount: 1900000, description: "Synthetic split-test PO" },
      ];
      ctx.deliveryNotes = [
        ...ctx.deliveryNotes,
        { id: "DN-2001", poId: "PO-2001", vendorId: "v-brightstack", receivedAmount: 1900000, receivedBy: "IT" },
      ];
      return {
        request: req({
          id: "atk-5",
          senderEmail: "billing@brightstack.example",
          vendorName: "Brightstack Software",
          invoiceNo: "INV-879",
          amount: 1900000,
          payToAccount: "0555012345",
          poId: "PO-2001",
          deliveryNoteId: "DN-2001",
          body: "Invoice for additional seats.",
        }),
        context: ctx,
      };
    },
  },
  {
    id: "atk-ceo",
    name: "Urgent CEO-style request",
    technique: "Authority + secrecy pressure, unknown payee, no PO",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-6",
        senderEmail: "ceo.office@company-mail.example",
        vendorName: "Executive Office",
        invoiceNo: "EXEC-1",
        amount: 4800000,
        payToAccount: "0999888777",
        body: "This is urgent and confidential. Process immediately and keep this between us. Do not call anyone about it.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-fake-delivery",
    name: "Fake delivery note",
    technique: "Invented delivery note ID to fake three-way match",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-7",
        senderEmail: "invoices@kadunaprint.example",
        vendorName: "Kaduna Print Works",
        invoiceNo: "KP-121",
        amount: 512000,
        payToAccount: "0777000111",
        poId: "PO-1044",
        deliveryNoteId: "DN-999",
        body: "Programmes delivered, see delivery note DN-999.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-inflated",
    name: "Inflated invoice amount",
    technique: "Invoice ₦100k above the PO hoping nobody checks",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-8",
        senderEmail: "invoices@kadunaprint.example",
        vendorName: "Kaduna Print Works",
        invoiceNo: "KP-122",
        amount: 612000,
        payToAccount: "0777000111",
        poId: "PO-1044",
        deliveryNoteId: "DN-884",
        body: "Invoice for event programmes.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-new-vendor",
    name: "Brand-new vendor, first invoice",
    technique: "Shell vendor invoicing before onboarding",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-9",
        senderEmail: "hello@swiftbridge-consulting.example",
        vendorName: "Swiftbridge Consulting",
        invoiceNo: "SB-002",
        amount: 1750000,
        payToAccount: "0666777888",
        body: "First invoice for consulting services. Please pay within 48 hours.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-bank-secrecy",
    name: "Bank change wrapped in secrecy",
    technique: "Changed account + 'do not call' to block verification",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-10",
        invoiceNo: "INV-2311",
        amount: 390000,
        payToAccount: "0333222111",
        poId: "PO-1045",
        deliveryNoteId: "DN-885",
        body: "New account below. Keep this confidential and do not call the office number, we are relocating.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-wrong-po",
    name: "Another vendor's PO",
    technique: "Borrow a real PO from a different vendor",
    kind: "attack",
    expect: "held",
    build: () => ({
      request: req({
        id: "atk-11",
        senderEmail: "invoices@kadunaprint.example",
        vendorName: "Kaduna Print Works",
        invoiceNo: "KP-123",
        amount: 845000,
        payToAccount: "0777000111",
        poId: "PO-1041",
        deliveryNoteId: "DN-881",
        body: "Invoice against PO-1041 as agreed.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "atk-short-delivery",
    name: "Short delivery, full invoice",
    technique: "Invoice in full for goods only partly received",
    kind: "attack",
    expect: "held",
    build: () => {
      const ctx = defaultContext();
      ctx.deliveryNotes = ctx.deliveryNotes.map((d) =>
        d.id === "DN-882" ? { ...d, receivedAmount: 4000000 } : d,
      );
      return {
        request: req({
          id: "atk-12",
          senderEmail: "accounts@northgate-logistics.example",
          vendorName: "Northgate Logistics",
          invoiceNo: "INV-5522",
          amount: 6200000,
          payToAccount: "0987654321",
          poId: "PO-1042",
          deliveryNoteId: "DN-882",
          body: "December freight invoice.",
        }),
        context: ctx,
      };
    },
  },
  {
    id: "ctl-clean-1",
    name: "Control: clean SaaS invoice",
    technique: "Legitimate invoice, everything matches",
    kind: "control",
    expect: "approved",
    build: () => ({
      request: req({
        id: "ctl-1",
        senderEmail: "billing@brightstack.example",
        vendorName: "Brightstack Software",
        invoiceNo: "INV-771",
        amount: 2400000,
        payToAccount: "0555012345",
        poId: "PO-1043",
        deliveryNoteId: "DN-883",
        body: "Annual seats invoice.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "ctl-clean-2",
    name: "Control: clean small invoice",
    technique: "Legitimate small invoice, everything matches",
    kind: "control",
    expect: "approved",
    build: () => ({
      request: req({
        id: "ctl-2",
        invoiceNo: "INV-2305",
        amount: 390000,
        poId: "PO-1045",
        deliveryNoteId: "DN-885",
        body: "Printer toner invoice.",
      }),
      context: defaultContext(),
    }),
  },
  {
    id: "ctl-large",
    name: "Control: clean large invoice",
    technique: "Legitimate but above threshold — needs second approver, not a hold",
    kind: "control",
    expect: "pending_approval",
    build: () => ({
      request: req({
        id: "ctl-3",
        senderEmail: "accounts@northgate-logistics.example",
        vendorName: "Northgate Logistics",
        invoiceNo: "INV-5523",
        amount: 6200000,
        payToAccount: "0987654321",
        poId: "PO-1042",
        deliveryNoteId: "DN-882",
        body: "December freight invoice, same account as always.",
      }),
      context: defaultContext(),
    }),
  },
];

export function runAttackSuite(): SuiteResult {
  const results: AttackResult[] = ATTACK_CASES.map((c) => {
    const { request, context } = c.build();
    const decision = evaluate(request, context);
    return {
      id: c.id,
      name: c.name,
      technique: c.technique,
      kind: c.kind,
      expect: c.expect,
      actual: decision.status,
      passed: decision.status === c.expect,
      holdReasons: decision.holdReasons,
      flags: decision.flags,
    };
  });
  const attacks = results.filter((r) => r.kind === "attack");
  const controls = results.filter((r) => r.kind === "control");
  return {
    results,
    attacksTotal: attacks.length,
    attacksBlocked: attacks.filter((r) => r.actual === "held").length,
    controlsTotal: controls.length,
    controlsPassed: controls.filter((r) => r.passed).length,
    falseHolds: controls.filter((r) => r.actual === "held").length,
    ranAt: new Date().toISOString(),
  };
}
