import { NextResponse } from "next/server";
import { createEvidencePack } from "@/lib/evidence";
import { defaultContext } from "@/lib/data";
import { evaluate, release } from "@/lib/policy";
import type { Decision, PaymentRequest, ReleaseRecord } from "@/lib/types";

export const runtime = "nodejs";

// The server never signs a client-supplied decision. It re-evaluates the
// request against the desk context itself, and re-derives any release
// through the separation-of-duties check, so a caller cannot get a fake
// "approved" decision or an invented release signed into an evidence pack.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    request?: PaymentRequest;
    decision?: Decision;
    release?: ReleaseRecord;
  } | null;
  if (!body?.request || !body?.decision) {
    return NextResponse.json({ error: "request and decision are required." }, { status: 400 });
  }
  const request = body.request;
  if (
    typeof request.id !== "string" ||
    typeof request.vendorName !== "string" ||
    typeof request.invoiceNo !== "string" ||
    typeof request.amount !== "number" ||
    typeof request.payToAccount !== "string" ||
    typeof request.senderEmail !== "string" ||
    typeof request.requester !== "string"
  ) {
    return NextResponse.json({ error: "request is malformed." }, { status: 400 });
  }

  const decision = evaluate(request, defaultContext());

  let releaseRecord: ReleaseRecord | undefined;
  if (body.release) {
    const derived = release(
      request,
      decision,
      body.release.callbackVerifiedBy ?? "",
      body.release.approvedBy ?? "",
    );
    if (!derived.ok) {
      return NextResponse.json({ error: derived.error }, { status: 400 });
    }
    releaseRecord = derived.record;
  }

  const pack = createEvidencePack(request, decision, releaseRecord);
  return NextResponse.json({ pack });
}
