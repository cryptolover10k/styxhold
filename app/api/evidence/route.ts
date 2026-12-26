import { NextResponse } from "next/server";
import { createEvidencePack } from "@/lib/evidence";
import { defaultContext } from "@/lib/data";
import { evaluate, release } from "@/lib/policy";
import { isBoundedString, isRecord, readJsonBody } from "@/lib/http";
import type { PaymentRequest, ReleaseRecord } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Full shape check before the engine sees the request. Stress testing
 * (2026-12-26) found missing/wrong-typed fields (e.g. no currency, a numeric
 * release verifier) crashing the route with 500s, and unbounded strings
 * being echoed back in signed packs. Amount must be finite: 1e999 parses to
 * Infinity, which JSON then serialises as null and crashes clients.
 */
function validRequest(r: unknown): r is PaymentRequest {
  if (!isRecord(r)) return false;
  return (
    isBoundedString(r.id, 200, 1) &&
    isBoundedString(r.requester, 200) &&
    isBoundedString(r.senderEmail, 320) &&
    isBoundedString(r.subject, 1000) &&
    isBoundedString(r.body, 20000) &&
    isBoundedString(r.vendorName, 200) &&
    isBoundedString(r.invoiceNo, 100) &&
    typeof r.amount === "number" &&
    Number.isFinite(r.amount) &&
    isBoundedString(r.currency, 10) &&
    isBoundedString(r.payToAccount, 32) &&
    (r.payToBankName === undefined || isBoundedString(r.payToBankName, 200)) &&
    (r.poId === undefined || isBoundedString(r.poId, 100)) &&
    (r.deliveryNoteId === undefined || isBoundedString(r.deliveryNoteId, 100)) &&
    isBoundedString(r.receivedAt, 40) &&
    (r.dueDate === undefined || isBoundedString(r.dueDate, 40)) &&
    isBoundedString(r.label, 200)
  );
}

// The server never signs a client-supplied decision. It re-evaluates the
// request against the desk context itself, and re-derives any release
// through the separation-of-duties check, so a caller cannot get a fake
// "approved" decision or an invented release signed into an evidence pack.
export async function POST(req: Request) {
  const parsed = await readJsonBody(req, 256_000);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = isRecord(parsed.body) ? parsed.body : null;
  if (!body?.request || !isRecord(body.decision)) {
    return NextResponse.json({ error: "request and decision are required." }, { status: 400 });
  }
  if (!validRequest(body.request)) {
    return NextResponse.json({ error: "request is malformed." }, { status: 400 });
  }
  const request = body.request;
  const decision = evaluate(request, defaultContext());

  let releaseRecord: ReleaseRecord | undefined;
  if (body.release !== undefined && body.release !== null) {
    if (
      !isRecord(body.release) ||
      !isBoundedString(body.release.callbackVerifiedBy, 200) ||
      !isBoundedString(body.release.approvedBy, 200)
    ) {
      return NextResponse.json({ error: "release is malformed." }, { status: 400 });
    }
    const derived = release(
      request,
      decision,
      body.release.callbackVerifiedBy,
      body.release.approvedBy,
    );
    if (!derived.ok) {
      return NextResponse.json({ error: derived.error }, { status: 400 });
    }
    releaseRecord = derived.record;
  }

  const pack = createEvidencePack(request, decision, releaseRecord);
  return NextResponse.json({ pack });
}
