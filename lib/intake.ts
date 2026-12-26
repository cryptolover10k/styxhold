// Intake agent: turns a raw invoice / payment-change email into structured
// fields. A model may do the parsing when one is configured via env vars
// (STYXHOLD_MODEL_API_KEY, STYXHOLD_MODEL_BASE_URL, STYXHOLD_MODEL —
// OpenAI-compatible, e.g. FortyTwo). With no key, a deterministic parser
// runs instead, so the demo works with zero keys. Either way, Intake only
// extracts fields; the policy engine in lib/policy.ts makes every decision.
// No key is ever stored in the repo or logged.

import type { PaymentRequest } from "./types";

export interface IntakeResult {
  request: PaymentRequest;
  parser: "deterministic" | "model";
  notes: string[];
}

const KNOWN_VENDORS = [
  "Apex Office Supplies Ltd",
  "Northgate Logistics",
  "Brightstack Software",
  "Kaduna Print Works",
];

/** Vendor-master domains, so Intake can name the vendor from the sender. */
const VENDOR_DOMAINS: Record<string, string> = {
  "apexsupplies.example": "Apex Office Supplies Ltd",
  "northgate-logistics.example": "Northgate Logistics",
  "brightstack.example": "Brightstack Software",
  "kadunaprint.example": "Kaduna Print Works",
};

function firstMatch(text: string, patterns: RegExp[]): string | undefined {
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) return m[1].trim();
  }
  return undefined;
}

function parseAmount(raw: string): { amount: number; currency: string } {
  const patterns: { re: RegExp; currency?: string }[] = [
    // A stated total beats subtotal/VAT lines elsewhere in the email.
    { re: /\b(?:grand total|total(?: amount)?(?: due)?|amount due|balance due)\s*[:=]?\s*(₦|NGN|USD|EUR|GBP|\$|€|£)?\s*([\d,]+(?:\.\d+)?)\s*(million|thousand|m|k)?\b/i },
    { re: /(₦|NGN|USD|EUR|GBP|\$|€|£)\s*([\d,]+(?:\.\d+)?)\s*(million|thousand|m|k)?\b/i },
    { re: /\bamount\s*[:=]?\s*(₦|NGN|USD|EUR|GBP|\$|€|£)?\s*([\d,]+(?:\.\d+)?)\s*(million|thousand|m|k)?\b/i },
    { re: /([\d,]{4,}(?:\.\d+)?)\s*(million|thousand)?\s*(?:naira|NGN)\b/i, currency: "NGN" },
  ];
  const symbolCurrency: Record<string, string> = {
    "₦": "NGN", NGN: "NGN", USD: "USD", $: "USD", EUR: "EUR", "€": "EUR", GBP: "GBP", "£": "GBP",
  };
  for (const { re, currency } of patterns) {
    const m = raw.match(re);
    if (!m) continue;
    // Suffix pattern has no currency group; the others capture it first.
    const [curRaw, numRaw, multRaw] = currency ? [currency, m[1], m[2]] : [m[1], m[2], m[3]];
    const base = Number(String(numRaw).replace(/,/g, ""));
    if (!base) continue;
    const mult = multRaw
      ? /million|^m$/i.test(multRaw) ? 1_000_000 : 1_000
      : 1;
    const amount = Math.round(base * mult * 100) / 100;
    // A several-hundred-digit "amount" parses to Infinity, which JSON
    // serialises as null and crashes clients (stress test 2026-12-26).
    // Anything beyond a sane payables ceiling is treated as unparsed,
    // so policy holds it instead of approving nonsense.
    if (!Number.isFinite(amount) || amount > 1e15) continue;
    return {
      amount,
      currency: symbolCurrency[String(curRaw ?? "NGN").toUpperCase()] ?? "NGN",
    };
  }
  return { amount: 0, currency: "NGN" };
}

function parseInvoiceNo(raw: string): string | undefined {
  const patterns = [
    /\binvoice\s*(?:no\.?|number|#)?\s*[:#]?\s*([A-Z]{1,4}-?\d{2,}|\d{3,})/gi,
    /\binv\.?\s*(?:no\.?|number|#)?\s*[:#]?\s*([A-Z]{0,4}-?\d{2,})/gi,
    /\b(INV-\d+|KP-\d+|SB-\d+)\b/g,
  ];
  for (const re of patterns) {
    for (const m of raw.matchAll(re)) {
      const candidate = m[1].toUpperCase();
      // A PO/DN reference after the word "invoice" is not an invoice number.
      if (/^(PO|DN)-?\d+$/.test(candidate)) continue;
      return candidate;
    }
  }
  return undefined;
}

function parseAccount(raw: string): string | undefined {
  const labelled = raw.match(
    /account\s*(?:number|no\.?)?\s*[:#]?\s*(\d[\d -]{8,}\d)/i,
  );
  const candidates = [
    labelled?.[1],
    raw.match(/\b(\d{4}[ -]\d{3}[ -]\d{3})\b/)?.[1],
    raw.match(/\b(\d{10})\b/)?.[1],
  ];
  for (const c of candidates) {
    if (!c) continue;
    const digits = c.replace(/\D/g, "");
    if (digits.length === 10) return digits;
  }
  return undefined;
}

/** Deterministic parser: regex extraction, no model, fully offline. */
export function parseDeterministic(raw: string, id: string): IntakeResult {
  const notes: string[] = [];
  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  const subject =
    firstMatch(raw, [/^subject:\s*(.+)$/im]) ?? lines[0] ?? "Pasted payment request";
  const senderEmail =
    firstMatch(raw, [/^from:\s*.*?([\w.+-]+@[\w-]+\.[\w.]+)/im, /([\w.+-]+@[\w-]+\.[\w.]+)/]) ??
    "";
  if (!senderEmail) notes.push("No sender email found; desk will treat sender as unverified and hold.");

  const senderDomain = senderEmail.split("@")[1]?.toLowerCase().replace(/\.+$/, "") ?? "";
  const vendorFromDomain = Object.entries(VENDOR_DOMAINS).find(
    ([domain]) => senderDomain === domain || senderDomain.endsWith("." + domain),
  )?.[1];
  const vendorName =
    vendorFromDomain ??
    KNOWN_VENDORS.find((v) => raw.toLowerCase().includes(v.toLowerCase())) ??
    firstMatch(raw, [/^vendor:\s*(.+)$/im, /^from:\s*([^<\n]+)</im]) ??
    "Unknown vendor";
  if (vendorName === "Unknown vendor") notes.push("Vendor not recognised; policy will hold as new vendor.");

  const invoiceNo = parseInvoiceNo(raw) ?? "UNKNOWN";
  if (invoiceNo === "UNKNOWN") notes.push("No invoice number found.");

  const { amount, currency } = parseAmount(raw);
  if (!amount) notes.push("No amount found; policy cannot approve a zero-amount request against a PO.");
  if (currency !== "NGN") notes.push(`Amount is in ${currency}; desk purchase orders are NGN, so policy will hold.`);

  const payToAccount = parseAccount(raw) ?? "0000000000";
  if (payToAccount === "0000000000") notes.push("No 10-digit account number found.");

  const poId = firstMatch(raw, [/\b(PO-\d+)\b/i])?.toUpperCase();
  const deliveryNoteId = firstMatch(raw, [/\b(DN-\d+)\b/i])?.toUpperCase();

  return {
    parser: "deterministic",
    notes,
    request: {
      id,
      requester: "Adaeze Okafor (AP clerk)",
      // Field caps: a pasted email must not inject kilometre-long vendor
      // names/subjects into the queue UI or evidence packs.
      senderEmail: senderEmail.slice(0, 320),
      subject: subject.slice(0, 1000),
      body: raw,
      vendorName: vendorName.slice(0, 200),
      invoiceNo: invoiceNo.toUpperCase().slice(0, 100),
      amount,
      currency,
      payToAccount,
      poId,
      deliveryNoteId,
      receivedAt: new Date().toISOString().slice(0, 10),
      label: "Pasted email (Intake)",
    },
  };
}

interface ModelConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export function modelConfigFromEnv(): ModelConfig | null {
  const apiKey = process.env.STYXHOLD_MODEL_API_KEY;
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: process.env.STYXHOLD_MODEL_BASE_URL ?? "https://api.fortytwo.network/v1",
    model: process.env.STYXHOLD_MODEL ?? "qwen/qwen4-35b-a3b",
  };
}

/**
 * Model adapter (server-side only). Asks the model for strict JSON fields,
 * then validates shape before trusting anything. Any failure falls back to
 * the deterministic parser and says so — a model outage must never block
 * or silently change a payment decision.
 */
export async function parseWithModel(
  raw: string,
  id: string,
  cfg: ModelConfig,
): Promise<IntakeResult> {
  const fallback = parseDeterministic(raw, id);
  try {
    const res = await fetch(`${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Extract payment-request fields from the email. Reply with ONLY a JSON object: {\"vendorName\":string,\"invoiceNo\":string,\"amount\":number,\"payToAccount\":string,\"senderEmail\":string,\"poId\":string|null,\"deliveryNoteId\":string|null}. Use null when absent. Never invent values.",
          },
          { role: "user", content: raw },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      return {
        ...fallback,
        notes: [...fallback.notes, `Model parser unavailable (HTTP ${res.status}); deterministic parser used.`],
      };
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content ?? "";
    const jsonText = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
    const fields = JSON.parse(jsonText) as Record<string, unknown>;
    const str = (v: unknown) =>
      typeof v === "string" && v ? v.slice(0, 320) : undefined;
    const amount =
      typeof fields.amount === "number" &&
      Number.isFinite(fields.amount) &&
      fields.amount > 0 &&
      fields.amount <= 1e15
        ? fields.amount
        : fallback.request.amount;
    return {
      parser: "model",
      notes: [`Parsed by model ${cfg.model}; fields validated before use. Policy decision is still deterministic.`],
      request: {
        ...fallback.request,
        vendorName: str(fields.vendorName) ?? fallback.request.vendorName,
        invoiceNo: (str(fields.invoiceNo) ?? fallback.request.invoiceNo).toUpperCase(),
        amount,
        payToAccount: str(fields.payToAccount) ?? fallback.request.payToAccount,
        senderEmail: str(fields.senderEmail) ?? fallback.request.senderEmail,
        poId: str(fields.poId)?.toUpperCase() ?? fallback.request.poId,
        deliveryNoteId:
          str(fields.deliveryNoteId)?.toUpperCase() ?? fallback.request.deliveryNoteId,
      },
    };
  } catch {
    return {
      ...fallback,
      notes: [...fallback.notes, "Model parser failed; deterministic parser used."],
    };
  }
}

export async function parseIntake(raw: string, id: string): Promise<IntakeResult> {
  const cfg = modelConfigFromEnv();
  if (!cfg) return parseDeterministic(raw, id);
  return parseWithModel(raw, id, cfg);
}
