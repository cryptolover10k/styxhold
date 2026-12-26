import { NextResponse } from "next/server";
import { createEvidencePack } from "@/lib/evidence";
import type { Decision, PaymentRequest, ReleaseRecord } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    request?: PaymentRequest;
    decision?: Decision;
    release?: ReleaseRecord;
  } | null;
  if (!body?.request || !body?.decision) {
    return NextResponse.json({ error: "request and decision are required." }, { status: 400 });
  }
  const pack = createEvidencePack(body.request, body.decision, body.release);
  return NextResponse.json({ pack });
}
