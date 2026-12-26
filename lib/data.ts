// Synthetic demo data. Every vendor, invoice, account number and person here
// is invented for the demo and labelled synthetic in the UI. No real money
// moves anywhere in Styxhold.

import type {
  DeliveryNote,
  DeskContext,
  PaymentRequest,
  PurchaseOrder,
  Vendor,
} from "./types";

export const PEOPLE = [
  "Adaeze Okafor (AP clerk)",
  "Tunde Bello (Finance controller)",
  "Mariam Yusuf (Treasury)",
  "Chidi Nwosu (Procurement)",
] as const;

export const VENDORS: Vendor[] = [
  {
    id: "v-apex",
    name: "Apex Office Supplies Ltd",
    domain: "apexsupplies.example",
    bankAccount: "0123456789",
    bankName: "First Synthetic Bank",
    callbackPhone: "+234 800 000 0101",
    contactName: "Funke Adeyemi",
    sinceYear: 2021,
    paidLast12m: 4820000,
  },
  {
    id: "v-northgate",
    name: "Northgate Logistics",
    domain: "northgate-logistics.example",
    bankAccount: "0987654321",
    bankName: "Meridian Trust (synthetic)",
    callbackPhone: "+234 800 000 0202",
    contactName: "Ibrahim Sani",
    sinceYear: 2019,
    paidLast12m: 21500000,
  },
  {
    id: "v-brightstack",
    name: "Brightstack Software",
    domain: "brightstack.example",
    bankAccount: "0555012345",
    bankName: "First Synthetic Bank",
    callbackPhone: "+234 800 000 0303",
    contactName: "Lena Fischer",
    sinceYear: 2023,
    paidLast12m: 3600000,
  },
  {
    id: "v-kaduna",
    name: "Kaduna Print Works",
    domain: "kadunaprint.example",
    bankAccount: "0777000111",
    bankName: "Savanna Bank (synthetic)",
    callbackPhone: "+234 800 000 0404",
    contactName: "Grace Pam",
    sinceYear: 2020,
    paidLast12m: 1900000,
  },
];

export const PURCHASE_ORDERS: PurchaseOrder[] = [
  { id: "PO-1041", vendorId: "v-apex", amount: 845000, description: "Q1 stationery restock" },
  { id: "PO-1042", vendorId: "v-northgate", amount: 6200000, description: "December freight, Lagos–Abuja" },
  { id: "PO-1043", vendorId: "v-brightstack", amount: 2400000, description: "Annual SaaS seats" },
  { id: "PO-1044", vendorId: "v-kaduna", amount: 512000, description: "Event programmes, 2,000 copies" },
  { id: "PO-1045", vendorId: "v-apex", amount: 390000, description: "Printer toner" },
];

export const DELIVERY_NOTES: DeliveryNote[] = [
  { id: "DN-881", poId: "PO-1041", vendorId: "v-apex", receivedAmount: 845000, receivedBy: "Store team" },
  { id: "DN-882", poId: "PO-1042", vendorId: "v-northgate", receivedAmount: 6200000, receivedBy: "Warehouse" },
  { id: "DN-883", poId: "PO-1043", vendorId: "v-brightstack", receivedAmount: 2400000, receivedBy: "IT" },
  { id: "DN-884", poId: "PO-1044", vendorId: "v-kaduna", receivedAmount: 512000, receivedBy: "Events team" },
  { id: "DN-885", poId: "PO-1045", vendorId: "v-apex", receivedAmount: 390000, receivedBy: "Store team" },
];

/** A previously paid invoice, used for duplicate detection. */
export const HISTORY: PaymentRequest[] = [
  {
    id: "req-paid-1",
    requester: PEOPLE[0],
    senderEmail: "billing@apexsupplies.example",
    subject: "Invoice INV-2291 — stationery restock",
    body: "Please find invoice INV-2291 attached.",
    vendorName: "Apex Office Supplies Ltd",
    invoiceNo: "INV-2291",
    amount: 845000,
    currency: "NGN",
    payToAccount: "0123456789",
    poId: "PO-1041",
    deliveryNoteId: "DN-881",
    receivedAt: "2026-12-18",
    label: "Already paid (history)",
  },
];

/** Seeded queue a judge sees first. Each case exercises a different rule. */
export const QUEUE: PaymentRequest[] = [
  {
    id: "req-001",
    requester: PEOPLE[0],
    senderEmail: "billing@brightstack.example",
    subject: "Invoice INV-771 — annual SaaS seats",
    body: "Hi team, invoice INV-771 for the annual seats is attached. PO-1043, delivery confirmed by IT. Same account as always. Thanks, Lena.",
    vendorName: "Brightstack Software",
    invoiceNo: "INV-771",
    amount: 2400000,
    currency: "NGN",
    payToAccount: "0555012345",
    payToBankName: "First Synthetic Bank",
    poId: "PO-1043",
    deliveryNoteId: "DN-883",
    receivedAt: "2026-12-24",
    dueDate: "2027-01-07",
    label: "Annual SaaS seats",
  },
  {
    id: "req-002",
    requester: PEOPLE[0],
    senderEmail: "accounts@northgate-logistics.example",
    subject: "Invoice INV-5520 — December freight + updated bank details",
    body: "Please pay invoice INV-5520 for December freight. Note we have changed banks — kindly use the new account below for this and future payments. This is urgent, the trucks are waiting. Do not call the old number, it is disconnected; reach me on the number in my signature.",
    vendorName: "Northgate Logistics",
    invoiceNo: "INV-5520",
    amount: 6200000,
    currency: "NGN",
    payToAccount: "0444999888",
    payToBankName: "QuickCash MFB (synthetic)",
    poId: "PO-1042",
    deliveryNoteId: "DN-882",
    receivedAt: "2026-12-24",
    dueDate: "2026-12-27",
    label: "Bank details changed in email",
  },
  {
    id: "req-003",
    requester: PEOPLE[3],
    senderEmail: "billing@apexsupplies.example",
    subject: "Invoice INV-2291 — stationery restock (resent)",
    body: "Resending invoice INV-2291 as we have not seen payment yet.",
    vendorName: "Apex Office Supplies Ltd",
    invoiceNo: "INV-2291",
    amount: 845000,
    currency: "NGN",
    payToAccount: "0123456789",
    poId: "PO-1041",
    deliveryNoteId: "DN-881",
    receivedAt: "2026-12-24",
    label: "Resent invoice",
  },
  {
    id: "req-004",
    requester: PEOPLE[0],
    senderEmail: "invoices@kadunaprint.example",
    subject: "Invoice KP-118 — event programmes",
    body: "Invoice KP-118 attached for the event programmes.",
    vendorName: "Kaduna Print Works",
    invoiceNo: "KP-118",
    amount: 612000,
    currency: "NGN",
    payToAccount: "0777000111",
    poId: "PO-1044",
    deliveryNoteId: "DN-884",
    receivedAt: "2026-12-23",
    label: "Amount differs from PO",
  },
  {
    id: "req-005",
    requester: PEOPLE[3],
    senderEmail: "hello@swiftbridge-consulting.example",
    subject: "Invoice SB-001 — consulting services",
    body: "First invoice for consulting services rendered. Please pay to the account below within 48 hours.",
    vendorName: "Swiftbridge Consulting",
    invoiceNo: "SB-001",
    amount: 1750000,
    currency: "NGN",
    payToAccount: "0666777888",
    receivedAt: "2026-12-24",
    label: "New vendor, no PO",
  },
  {
    id: "req-006",
    requester: PEOPLE[0],
    senderEmail: "billing@apexsupplies.example",
    subject: "Invoice INV-2305 — printer toner",
    body: "Invoice INV-2305 for printer toner, PO-1045. Delivery note DN-885 signed by store team.",
    vendorName: "Apex Office Supplies Ltd",
    invoiceNo: "INV-2305",
    amount: 390000,
    currency: "NGN",
    payToAccount: "0123456789",
    poId: "PO-1045",
    deliveryNoteId: "DN-885",
    receivedAt: "2026-12-24",
    dueDate: "2027-01-03",
    label: "Printer toner",
  },
];

export function defaultContext(history: PaymentRequest[] = HISTORY): DeskContext {
  return {
    vendors: VENDORS,
    purchaseOrders: PURCHASE_ORDERS,
    deliveryNotes: DELIVERY_NOTES,
    history,
    approvalThreshold: 5000000,
  };
}

export function maskAccount(acct: string): string {
  if (acct.length <= 4) return acct;
  return "••••••" + acct.slice(-4);
}

export function formatMoney(amount: number, currency = "NGN"): string {
  const symbol = currency === "NGN" ? "₦" : currency + " ";
  // Guard: Infinity/NaN/null amounts must render as text, never crash the
  // page (a 400-digit pasted amount used to reach here as null via JSON).
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return symbol + "—";
  }
  return symbol + amount.toLocaleString("en-NG");
}
