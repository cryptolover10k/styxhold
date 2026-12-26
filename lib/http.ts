// Bounded JSON body reading for API routes. Stress testing (2026-12-26)
// showed the routes happily buffered multi-megabyte bodies and crashed with
// 500s on wrong-typed fields; every route now caps body size and validates
// field types before touching the engine.

export type JsonBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; status: number; error: string };

/** Read and parse a JSON body, refusing anything over `limitBytes`. */
export async function readJsonBody(
  req: Request,
  limitBytes: number,
): Promise<JsonBodyResult> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > limitBytes) {
    return { ok: false, status: 413, error: "Request body too large." };
  }
  const text = await req.text().catch(() => "");
  if (text.length > limitBytes) {
    return { ok: false, status: 413, error: "Request body too large." };
  }
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "Request body must be valid JSON." };
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** String field within a length cap (empty allowed unless min > 0). */
export function isBoundedString(v: unknown, max: number, min = 0): v is string {
  return typeof v === "string" && v.length >= min && v.length <= max;
}
