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

/** Deterministic parser: regex extraction, no model, fully offline. */
export function parseDeterministic(raw: string, id: string): IntakeResult {
  const notes: string[] = [];
  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  const subject =
    firstMatch(raw, [/^subject:\s*(.+)$/im]) ?? lines[0] ?? "Pasted payment request";
  const senderEmail =
    firstMatch(raw, [/^from:\s*.*?([\w.+-]+@[\w-]+\.[\w.]+)/im, /([\w.+-]+@[\w-]+\.[\w.]+)/]) ??
    "unknown@unknown.example";
  if (senderEmail.startsWith("unknown@")) notes.push("No sender email found; desk will treat sender as unverified.");

  const senderDomain = senderEmail.split("@")[1]?.toLowerCase() ?? "";
  const vendorName =
    VENDOR_DOMAINS[senderDomain] ??
    KNOWN_VENDORS.find((v) => raw.toLowerCase().includes(v.toLowerCase())) ??
    firstMatch(raw, [/^vendor:\s*(.+)$/im, /^from:\s*([^<\n]+)</im]) ??
    "Unknown vendor";
  if (vendorName === "Unknown vendor") notes.push("Vendor not recognised; policy will hold as new vendor.");

  const invoiceNo =
    firstMatch(raw, [
      /invoice\s*(?:no\.?|number|#)?\s*[:#]?\s*([A-Z]{1,4}-?\d{2,})/i,
      /\b(INV-\d+|KP-\d+|SB-\d+)\b/,
    ]) ?? "UNKNOWN";
  if (invoiceNo === "UNKNOWN") notes.push("No invoice number found.");

  const amountRaw = firstMatch(raw, [
    /(?:₦|NGN|naira)\s*([\d,]+(?:\.\d{2})?)/i,
    /amount\s*[:=]?\s*(?:₦|NGN)?\s*([\d,]+(?:\.\d{2})?)/i,
    /([\d,]{5,}(?:\.\d{2})?)\s*(?:naira|NGN)/i,
  ]);
  const amount = amountRaw ? Number(amountRaw.replace(/,/g, "")) : 0;
  if (!amount) notes.push("No amount found; policy cannot approve a zero-amount request against a PO.");

  const payToAccount =
    firstMatch(raw, [
      /account\s*(?:number|no\.?)?\s*[:#]?\s*(\d{10})/i,
      /\b(\d{10})\b/,
    ]) ?? "0000000000";
  if (payToAccount === "0000000000") notes.push("No 10-digit account number found.");

  const poId = firstMatch(raw, [/\b(PO-\d+)\b/i])?.toUpperCase();
  const deliveryNoteId = firstMatch(raw, [/\b(DN-\d+)\b/i])?.toUpperCase();

  return {
    parser: "deterministic",
    notes,
    request: {
      id,
      requester: "Adaeze Okafor (AP clerk)",
      senderEmail,
      subject,
      body: raw,
      vendorName,
      invoiceNo: invoiceNo.toUpperCase(),
      amount,
      currency: "NGN",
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
    const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    const amount =
      typeof fields.amount === "number" && fields.amount > 0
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
