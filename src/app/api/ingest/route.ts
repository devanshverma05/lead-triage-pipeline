import { NextResponse } from "next/server";
import { ingestSchema } from "@/lib/validation";
import { createLead } from "@/lib/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
    const ip = request.headers.get("x-real-ip") || forwarded || "unknown";
    const limit = checkRateLimit(ip);
    if (!limit.allowed) return NextResponse.json({ error: "Too many requests. Please retry shortly." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > 100_000) return NextResponse.json({ error: "Request body is too large (maximum 100 KB)." }, { status: 413 });
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 100_000) return NextResponse.json({ error: "Request body is too large (maximum 100 KB)." }, { status: 413 });
    let body: unknown;
    try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
    if (!body || typeof body !== "object" || typeof (body as Record<string, unknown>).raw_text !== "string" || !(body as Record<string, string>).raw_text.trim()) {
      return NextResponse.json({ error: "raw_text is required and must be a non-empty string." }, { status: 400 });
    }
    const parsed = ingestSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid lead payload.", details: parsed.error.flatten().fieldErrors }, { status: 400 });
    const result = await createLead(parsed.data);
    return NextResponse.json({
      lead_id: result.lead.id,
      status: result.lead.status,
      extracted: result.lead.extracted,
      enrichment: result.lead.enrichment,
      routing_reason: result.lead.routing_reason,
      duplicate: result.duplicate,
    }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    console.error("ingest failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Lead processing failed." }, { status: 503 });
  }
}
