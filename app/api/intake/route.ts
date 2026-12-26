import { NextResponse } from "next/server";
import { parseIntake } from "@/lib/intake";
import { evaluate } from "@/lib/policy";
import { defaultContext } from "@/lib/data";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { raw?: string } | null;
  const raw = body?.raw?.trim();
  if (!raw) {
    return NextResponse.json({ error: "Paste an email first." }, { status: 400 });
  }
  if (raw.length > 20000) {
    return NextResponse.json({ error: "Email too long (20,000 character limit)." }, { status: 400 });
  }
  const id = `req-pasted-${Date.now()}`;
  const intake = await parseIntake(raw, id);
  const decision = evaluate(intake.request, defaultContext());
  return NextResponse.json({ ...intake, decision });
}
