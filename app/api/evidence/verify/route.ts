import { NextResponse } from "next/server";
import { verifyEvidencePack, type EvidencePack } from "@/lib/evidence";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { pack?: EvidencePack } | null;
  if (!body?.pack?.records) {
    return NextResponse.json({ error: "pack is required." }, { status: 400 });
  }
  return NextResponse.json({ result: verifyEvidencePack(body.pack) });
}
