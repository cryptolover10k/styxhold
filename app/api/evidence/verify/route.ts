import { NextResponse } from "next/server";
import { verifyEvidencePack, type EvidencePack } from "@/lib/evidence";
import { isRecord, readJsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const parsed = await readJsonBody(req, 256_000);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = isRecord(parsed.body) ? parsed.body : null;
  if (!isRecord(body?.pack)) {
    return NextResponse.json({ error: "pack is required." }, { status: 400 });
  }
  // verifyEvidencePack is defensive about malformed packs (wrong-typed
  // records used to crash this route with a 500); it reports problems
  // instead of throwing.
  return NextResponse.json({
    result: verifyEvidencePack(body.pack as unknown as EvidencePack),
  });
}
