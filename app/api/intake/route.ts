import { NextResponse } from "next/server";
import { parseIntake } from "@/lib/intake";
import { evaluate } from "@/lib/policy";
import { defaultContext } from "@/lib/data";
import { isRecord, readJsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const parsed = await readJsonBody(req, 64_000);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = isRecord(parsed.body) ? parsed.body : null;
  // raw must be a string: a number/object/array used to crash with a 500.
  const raw = typeof body?.raw === "string" ? body.raw.trim() : "";
  if (!raw) {
    return NextResponse.json({ error: "Paste an email first." }, { status: 400 });
  }
  if (raw.length > 20000) {
    return NextResponse.json({ error: "Email too long (20,000 character limit)." }, { status: 400 });
  }
  // randomUUID, not Date.now(): rapid parallel pastes must never share an id
  // (the UI keys queue rows and releases by request id).
  const id = `req-pasted-${crypto.randomUUID()}`;
  const intake = await parseIntake(raw, id);
  const decision = evaluate(intake.request, defaultContext());
  return NextResponse.json({ ...intake, decision });
}
