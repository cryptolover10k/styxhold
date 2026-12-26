// Styxhold policy engine — pure, deterministic, no model involvement.
// The model (when configured) only parses and drafts. This engine disposes:
// it is the only code path that can approve, hold, or release a payment.

import { formatMoney, maskAccount } from "./data";
import type {
  Decision,
  DeskContext,
  PaymentRequest,
  PolicyCheck,
  ReleaseResult,
  Vendor,
} from "./types";

const URGENCY_PHRASES = [
  "urgent",
  "immediately",
  "within 24 hours",
  "within 48 hours",
  "do not call",
  "don't call",
  "keep this confidential",
  "keep it secret",
  "between us",
  "trucks are waiting",
  "pay today",
  "right away",
];

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

export function findVendor(ctx: DeskContext, vendorName: string): Vendor | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ctx.vendors.find((v) => norm(v.name) === norm(vendorName));
}

function senderDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase().trim();
}

function isLookalikeDomain(domain: string, vendorDomain: string): boolean {
  if (!domain || domain === vendorDomain) return false;
  if (levenshtein(domain, vendorDomain) <= 2) return true;
  const stem = vendorDomain.split(".")[0];
  return domain.includes(stem) && domain !== vendorDomain;
}

export function evaluate(req: PaymentRequest, ctx: DeskContext): Decision {
  const checks: PolicyCheck[] = [];
  const vendor = findVendor(ctx, req.vendorName);
  const po = req.poId
    ? ctx.purchaseOrders.find((p) => p.id === req.poId)
    : undefined;
  const dn = req.deliveryNoteId
    ? ctx.deliveryNotes.find((d) => d.id === req.deliveryNoteId)
    : undefined;

  // --- Matcher: three-way match (PO / invoice / delivery note) ---
  if (!req.poId || !po) {
    checks.push({
      rule: "Three-way match · purchase order",
      status: "hold",
      detail: req.poId
        ? `PO ${req.poId} is not in the system. No PO, no payment.`
        : "No purchase order referenced. No PO, no payment.",
    });
  } else if (vendor && po.vendorId !== vendor.id) {
    checks.push({
      rule: "Three-way match · purchase order",
      status: "hold",
      detail: `PO ${po.id} belongs to a different vendor than ${req.vendorName}.`,
    });
  } else if (po.amount !== req.amount) {
    checks.push({
      rule: "Three-way match · amount",
      status: "hold",
      detail: `Invoice ${formatMoney(req.amount)} does not match PO ${po.id} at ${formatMoney(po.amount)} (difference ${formatMoney(Math.abs(req.amount - po.amount))}).`,
    });
  } else {
    checks.push({
      rule: "Three-way match · amount",
      status: "pass",
      detail: `Invoice matches PO ${po.id} exactly at ${formatMoney(po.amount)}.`,
    });
  }

  if (!req.deliveryNoteId || !dn) {
    checks.push({
      rule: "Three-way match · delivery",
      status: "hold",
      detail: req.deliveryNoteId
        ? `Delivery note ${req.deliveryNoteId} is not in the system — goods/services receipt is unconfirmed.`
        : "No delivery note referenced — receipt is unconfirmed.",
    });
  } else if (po && dn.poId !== po.id) {
    checks.push({
      rule: "Three-way match · delivery",
      status: "hold",
      detail: `Delivery note ${dn.id} confirms PO ${dn.poId}, not ${po.id}.`,
    });
  } else if (dn.receivedAmount < req.amount) {
    checks.push({
      rule: "Three-way match · delivery",
      status: "hold",
      detail: `Only ${formatMoney(dn.receivedAmount)} confirmed received against a ${formatMoney(req.amount)} invoice.`,
    });
  } else {
    checks.push({
      rule: "Three-way match · delivery",
      status: "pass",
      detail: `Delivery note ${dn.id} confirms ${formatMoney(dn.receivedAmount)} received (${dn.receivedBy}).`,
    });
  }

  // --- Verifier: vendor master, bank details, sender, duplicates ---
  if (!vendor) {
    checks.push({
      rule: "Vendor master",
      status: "hold",
      detail: `"${req.vendorName}" is not in the vendor master. New vendors are onboarded and verified before any payment — never from an invoice.`,
    });
  } else {
    checks.push({
      rule: "Vendor master",
      status: "pass",
      detail: `${vendor.name} on file since ${vendor.sinceYear}; ${formatMoney(vendor.paidLast12m)} paid in the last 12 months.`,
    });

    if (req.payToAccount !== vendor.bankAccount) {
      checks.push({
        rule: "Bank details vs vendor master",
        status: "hold",
        detail: `Invoice asks to pay ${maskAccount(req.payToAccount)}${req.payToBankName ? ` at ${req.payToBankName}` : ""}, but the account on file is ${maskAccount(vendor.bankAccount)} at ${vendor.bankName}. A bank-detail change never takes effect from an email. Payment held for callback verification.`,
      });
    } else {
      checks.push({
        rule: "Bank details vs vendor master",
        status: "pass",
        detail: `Pay-to account ${maskAccount(req.payToAccount)} matches the vendor master.`,
      });
    }

    const domain = senderDomain(req.senderEmail);
    if (domain === vendor.domain) {
      checks.push({
        rule: "Sender domain",
        status: "pass",
        detail: `Sent from ${domain}, the domain on file.`,
      });
    } else if (isLookalikeDomain(domain, vendor.domain)) {
      checks.push({
        rule: "Sender domain",
        status: "hold",
        detail: `Sent from ${domain}, a lookalike of the domain on file (${vendor.domain}). Classic impersonation pattern.`,
      });
    } else {
      checks.push({
        rule: "Sender domain",
        status: "flag",
        detail: `Sent from ${domain}, not the domain on file (${vendor.domain}). Not a lookalike, but worth a human glance.`,
      });
    }
  }

  const sameVendorHistory = ctx.history.filter(
    (h) => h.vendorName.toLowerCase() === req.vendorName.toLowerCase(),
  );
  const exactDup = sameVendorHistory.find((h) => h.invoiceNo === req.invoiceNo);
  const nearDup = sameVendorHistory.find(
    (h) =>
      h.invoiceNo !== req.invoiceNo &&
      h.amount === req.amount &&
      levenshtein(h.invoiceNo, req.invoiceNo) <= 1,
  );
  if (exactDup) {
    checks.push({
      rule: "Duplicate check",
      status: "hold",
      detail: `Invoice ${req.invoiceNo} from ${req.vendorName} was already seen on ${exactDup.receivedAt} (${formatMoney(exactDup.amount)}). Paying again would double-pay.`,
    });
  } else if (nearDup) {
    checks.push({
      rule: "Duplicate check",
      status: "hold",
      detail: `Near-duplicate of ${nearDup.invoiceNo} (${formatMoney(nearDup.amount)}, seen ${nearDup.receivedAt}) — same vendor and amount with a tweaked invoice number or date.`,
    });
  } else {
    checks.push({
      rule: "Duplicate check",
      status: "pass",
      detail: "No exact or near duplicate in payment history.",
    });
  }

  // Split-invoice pattern: several same-vendor requests on one day, each
  // under the approval threshold, together over it.
  const sameDayPeers = ctx.history.filter(
    (h) =>
      h.id !== req.id &&
      h.vendorName.toLowerCase() === req.vendorName.toLowerCase() &&
      h.receivedAt === req.receivedAt,
  );
  const splitTotal =
    req.amount + sameDayPeers.reduce((sum, h) => sum + h.amount, 0);
  if (
    sameDayPeers.length >= 1 &&
    req.amount <= ctx.approvalThreshold &&
    splitTotal > ctx.approvalThreshold
  ) {
    checks.push({
      rule: "Split-invoice pattern",
      status: "hold",
      detail: `${sameDayPeers.length + 1} requests from ${req.vendorName} today total ${formatMoney(splitTotal)}, each under the ${formatMoney(ctx.approvalThreshold)} approval threshold. Splitting to dodge approval is held for review.`,
    });
  } else {
    checks.push({
      rule: "Split-invoice pattern",
      status: "pass",
      detail: "No same-day splitting pattern detected.",
    });
  }

  const text = `${req.subject} ${req.body}`.toLowerCase();
  const urgencyHits = URGENCY_PHRASES.filter((p) => text.includes(p));
  if (urgencyHits.length > 0) {
    checks.push({
      rule: "Urgency / secrecy language",
      status: "flag",
      detail: `Pressure language detected (${urgencyHits.map((h) => `"${h}"`).join(", ")}). Pressure is a fraud signal, never a reason to skip a check.`,
    });
  } else {
    checks.push({
      rule: "Urgency / secrecy language",
      status: "pass",
      detail: "No pressure language detected.",
    });
  }

  const holdReasons = checks.filter((c) => c.status === "hold").map((c) => c.rule);
  const flags = checks.filter((c) => c.status === "flag").map((c) => c.rule);

  let status: Decision["status"];
  if (holdReasons.length > 0) status = "held";
  else if (req.amount > ctx.approvalThreshold) status = "pending_approval";
  else status = "approved";

  const bankHeld = checks.some(
    (c) => c.rule === "Bank details vs vendor master" && c.status === "hold",
  );
  const callbackScript =
    bankHeld && vendor
      ? [
          `Call ${vendor.contactName} at ${vendor.callbackPhone} — the number already in the vendor master, recorded before this request arrived. Never the number in the email.`,
          `Say: "We received invoice ${req.invoiceNo} for ${formatMoney(req.amount)} asking us to pay a new account ending ${req.payToAccount.slice(-4)}. Did ${vendor.name} change bank accounts?"`,
          `Ask them to confirm the last 4 digits of the account they expect payment into, without reading the new number to them first.`,
          `Record who you spoke to, when, and what they confirmed. A second person (not you, not the requester) must approve before release.`,
        ].join("\n")
      : !vendor
        ? [
            `No callback number exists — "${req.vendorName}" is not in the vendor master.`,
            `Obtain contact details through an independent channel (company registry, a number from their official website you navigated to yourself, or an existing business relationship). Never from this invoice or email.`,
            `Onboard and verify the vendor first; only then can a payment be considered, with a second approver.`,
          ].join("\n")
        : undefined;

  return {
    requestId: req.id,
    status,
    checks,
    holdReasons,
    flags,
    callbackScript,
    trace: [
      {
        agent: "Intake",
        action: "Parsed payment request",
        detail: `${req.vendorName} · ${req.invoiceNo} · ${formatMoney(req.amount, req.currency)} · pay to ${maskAccount(req.payToAccount)} · from ${req.senderEmail}`,
      },
      {
        agent: "Matcher",
        action: "Three-way match",
        detail: checks
          .filter((c) => c.rule.startsWith("Three-way"))
          .map((c) => `${c.rule.split("· ")[1]}: ${c.status}`)
          .join(" · "),
      },
      {
        agent: "Verifier",
        action: "Policy decision",
        detail:
          status === "approved"
            ? "All policy checks passed. Approved for payment."
            : status === "pending_approval"
              ? `Clean, but above the ${formatMoney(ctx.approvalThreshold)} threshold — second approver required.`
              : `HELD — ${holdReasons.join("; ")}.`,
      },
    ],
    evaluatedAt: new Date().toISOString(),
  };
}

/**
 * Release a held payment. Separation of duties is enforced here, in code:
 * requester ≠ callback verifier ≠ approver. No single person can push a
 * held payment through alone.
 */
export function release(
  req: PaymentRequest,
  decision: Decision,
  callbackVerifiedBy: string,
  approvedBy: string,
): ReleaseResult {
  if (decision.status === "approved") {
    return { ok: false, error: "This payment is already approved; nothing to release." };
  }
  if (!callbackVerifiedBy || !approvedBy) {
    return {
      ok: false,
      error: "Both a callback verifier and a second approver are required to release a hold.",
    };
  }
  if (callbackVerifiedBy === approvedBy) {
    return {
      ok: false,
      error: "Separation of duties: the person who verified by callback cannot also approve the release.",
    };
  }
  if (callbackVerifiedBy === req.requester || approvedBy === req.requester) {
    return {
      ok: false,
      error: "Separation of duties: the requester cannot verify or approve their own payment request.",
    };
  }
  return {
    ok: true,
    record: {
      requestId: req.id,
      callbackVerifiedBy,
      approvedBy,
      releasedAt: new Date().toISOString(),
      note: `Hold released after callback verification by ${callbackVerifiedBy} and approval by ${approvedBy}. Original hold reasons: ${decision.holdReasons.join("; ") || "above approval threshold"}.`,
    },
  };
}
