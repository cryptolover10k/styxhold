// Styxhold policy engine — pure, deterministic, no model involvement.
// The model (when configured) only parses and drafts. This engine disposes:
// it is the only code path that can approve, hold, or release a payment.

import { formatMoney, maskAccount, PEOPLE } from "./data";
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
  "asap",
  "act now",
  "within the hour",
  "time sensitive",
  "keep confidential",
  "strictly confidential",
  "do not contact",
  "don't tell",
  "keep secret",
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

/** Normalise a name for comparison: case, spacing and punctuation-insensitive. */
export function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Invoice numbers compare case/punctuation-insensitively (inv-2291 = INV-2291). */
function normInvoice(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Account numbers compare digits-only, so spaced/dashed writing still matches. */
function normAccount(s: string): string {
  return s.replace(/\D/g, "");
}

/** Person identity for separation of duties: role suffix, case and spacing ignored. */
function normPerson(s: string): string {
  if (typeof s !== "string") return "";
  return s.replace(/\([^)]*\)/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Cyrillic/Greek letters that render like Latin ones, folded before domain
// comparison so a homoglyph domain is recognised as a lookalike.
const CONFUSABLES: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y",
  "і": "i", "ј": "j", "ѕ": "s", "һ": "h", "ԁ": "d", "ɡ": "g", "ӏ": "l",
  "ο": "o", "α": "a", "ν": "v", "τ": "t", "κ": "k",
};
function foldConfusables(s: string): string {
  return [...s].map((ch) => CONFUSABLES[ch] ?? ch).join("");
}

function senderDomain(email: string): string {
  const parts = email.trim().split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return "";
  return parts[1].toLowerCase().replace(/\.+$/, "");
}

function isVendorDomain(domain: string, vendorDomain: string): boolean {
  // The domain on file, or a subdomain of it (billing@mail.vendor.example).
  return domain === vendorDomain || domain.endsWith("." + vendorDomain);
}

function isLookalikeDomain(domain: string, vendorDomain: string): boolean {
  if (!domain || isVendorDomain(domain, vendorDomain)) return false;
  const folded = foldConfusables(domain);
  if (folded !== domain && isVendorDomain(folded, vendorDomain)) return true;
  if (domain.split(".").some((label) => label.startsWith("xn--"))) return true;
  if (levenshtein(folded, vendorDomain) <= 2) return true;
  const stem = vendorDomain.split(".")[0];
  return folded.includes(stem);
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
  } else if ((req.currency ?? "").trim().toUpperCase() !== "NGN") {
    checks.push({
      rule: "Three-way match · amount",
      status: "hold",
      detail: `Invoice is in ${(req.currency ?? "").trim().toUpperCase() || "an unstated currency"}, but PO ${po.id} is an NGN purchase order. A currency mismatch never auto-approves.`,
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
  } else if (vendor && dn.vendorId !== vendor.id) {
    checks.push({
      rule: "Three-way match · delivery",
      status: "hold",
      detail: `Delivery note ${dn.id} was recorded under a different vendor than ${req.vendorName}.`,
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

    const accountMatches = normAccount(req.payToAccount) === normAccount(vendor.bankAccount);
    const bankMatches =
      !req.payToBankName || normName(req.payToBankName) === normName(vendor.bankName);
    if (!accountMatches || !bankMatches) {
      checks.push({
        rule: "Bank details vs vendor master",
        status: "hold",
        detail: accountMatches
          ? `Invoice asks to pay account ${maskAccount(req.payToAccount)} at ${req.payToBankName}, but the account on file is at ${vendor.bankName}. The same number at a different bank is a different account. Payment held for callback verification.`
          : `Invoice asks to pay ${maskAccount(req.payToAccount)}${req.payToBankName ? ` at ${req.payToBankName}` : ""}, but the account on file is ${maskAccount(vendor.bankAccount)} at ${vendor.bankName}. A bank-detail change never takes effect from an email. Payment held for callback verification.`,
      });
    } else {
      checks.push({
        rule: "Bank details vs vendor master",
        status: "pass",
        detail: `Pay-to account ${maskAccount(req.payToAccount)} matches the vendor master.`,
      });
    }

    const domain = senderDomain(req.senderEmail);
    if (!domain) {
      checks.push({
        rule: "Sender domain",
        status: "hold",
        detail: `Sender "${req.senderEmail || "(missing)"}" is not a verifiable email address. An unverifiable sender never auto-approves.`,
      });
    } else if (isVendorDomain(domain, vendor.domain)) {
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
    (h) => h.id !== req.id && normName(h.vendorName) === normName(req.vendorName),
  );
  const exactDup = sameVendorHistory.find(
    (h) => normInvoice(h.invoiceNo) === normInvoice(req.invoiceNo),
  );
  const nearDup = sameVendorHistory.find(
    (h) =>
      normInvoice(h.invoiceNo) !== normInvoice(req.invoiceNo) &&
      levenshtein(normInvoice(h.invoiceNo), normInvoice(req.invoiceNo)) <= 1 &&
      Math.abs(h.amount - req.amount) <= Math.max(1000, h.amount * 0.01),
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
      normName(h.vendorName) === normName(req.vendorName) &&
      h.receivedAt === req.receivedAt &&
      h.amount <= ctx.approvalThreshold,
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

  const text = `${req.subject} ${req.body}`
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ");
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
  if (decision.requestId !== req.id) {
    return { ok: false, error: "This decision belongs to a different payment request." };
  }
  if (decision.status === "approved") {
    return { ok: false, error: "This payment is already approved; nothing to release." };
  }
  const verifier = normPerson(callbackVerifiedBy ?? "");
  const approver = normPerson(approvedBy ?? "");
  if (!verifier || !approver) {
    return {
      ok: false,
      error: "Both a callback verifier and a second approver are required to release a hold.",
    };
  }
  const knownPeople = new Set(PEOPLE.map(normPerson));
  if (!knownPeople.has(verifier) || !knownPeople.has(approver)) {
    return {
      ok: false,
      error: "Verifier and approver must be people on the desk roster — invented names cannot release a hold.",
    };
  }
  if (verifier === approver) {
    return {
      ok: false,
      error: "Separation of duties: the person who verified by callback cannot also approve the release.",
    };
  }
  if (verifier === normPerson(req.requester) || approver === normPerson(req.requester)) {
    return {
      ok: false,
      error: "Separation of duties: the requester cannot verify or approve their own payment request.",
    };
  }
  return {
    ok: true,
    record: {
      requestId: req.id,
      callbackVerifiedBy: callbackVerifiedBy.trim(),
      approvedBy: approvedBy.trim(),
      releasedAt: new Date().toISOString(),
      note: `Hold released after callback verification by ${callbackVerifiedBy.trim()} and approval by ${approvedBy.trim()}. Original hold reasons: ${decision.holdReasons.join("; ") || "above approval threshold"}.`,
    },
  };
}
