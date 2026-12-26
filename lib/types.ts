// Styxhold core types. All data in this demo is synthetic.

export interface Vendor {
  id: string;
  name: string;
  /** Domain on file in the vendor master. */
  domain: string;
  /** Bank account on file (synthetic). The only account Styxhold will pay. */
  bankAccount: string;
  bankName: string;
  /** Callback number recorded BEFORE any change request arrived. */
  callbackPhone: string;
  contactName: string;
  sinceYear: number;
  /** Total paid to this vendor in the last 12 months (synthetic). */
  paidLast12m: number;
}

export interface PurchaseOrder {
  id: string;
  vendorId: string;
  amount: number;
  description: string;
}

export interface DeliveryNote {
  id: string;
  poId: string;
  vendorId: string;
  /** Value of goods confirmed received. */
  receivedAmount: number;
  receivedBy: string;
}

export interface PaymentRequest {
  id: string;
  /** Who submitted / forwarded this request into the desk. */
  requester: string;
  senderEmail: string;
  subject: string;
  body: string;
  vendorName: string;
  invoiceNo: string;
  amount: number;
  currency: string;
  /** Bank account printed on the invoice / in the email. */
  payToAccount: string;
  payToBankName?: string;
  poId?: string;
  deliveryNoteId?: string;
  /** ISO date the request arrived. */
  receivedAt: string;
  dueDate?: string;
  /** Label shown in the demo queue. */
  label: string;
}

export type CheckStatus = "pass" | "hold" | "flag";

export interface PolicyCheck {
  rule: string;
  status: CheckStatus;
  detail: string;
}

export type DecisionStatus = "approved" | "held" | "pending_approval";

export interface TraceStep {
  agent: "Intake" | "Matcher" | "Verifier" | "Adversary" | "Auditor";
  action: string;
  detail: string;
}

export interface Decision {
  requestId: string;
  status: DecisionStatus;
  checks: PolicyCheck[];
  /** Hold reasons, empty when approved. */
  holdReasons: string[];
  flags: string[];
  callbackScript?: string;
  trace: TraceStep[];
  evaluatedAt: string;
}

export interface DeskContext {
  vendors: Vendor[];
  purchaseOrders: PurchaseOrder[];
  deliveryNotes: DeliveryNote[];
  /** Requests already seen by the desk (for duplicate / split detection). */
  history: PaymentRequest[];
  /** Amounts above this need a second approver even when clean. */
  approvalThreshold: number;
}

export interface ReleaseRecord {
  requestId: string;
  callbackVerifiedBy: string;
  approvedBy: string;
  releasedAt: string;
  note: string;
}

export type ReleaseResult =
  | { ok: true; record: ReleaseRecord }
  | { ok: false; error: string };
