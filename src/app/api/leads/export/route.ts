import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import type { Lead } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function cell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  return `"${raw.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  try {
    const status = new URL(request.url).searchParams.get("status") ?? "ALL";
    let query = getSupabase().from("leads").select("*").order("created_at", { ascending: false }).limit(1000);
    if (status !== "ALL") query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const headers = ["lead_id", "source", "status", "contact_name", "email", "company_name", "company_domain", "intent", "urgency", "budget", "summary", "confidence_score", "domain_valid", "is_free_email", "website_live", "website_status_code", "routing_reason", "raw_text", "created_at"];
    const rows = (data ?? []) as Lead[];
    const csv = [headers, ...rows.map((lead) => [lead.id, lead.source, lead.status, lead.extracted.contact_name, lead.extracted.email, lead.extracted.company_name, lead.extracted.company_domain, lead.extracted.intent, lead.extracted.urgency, lead.extracted.budget, lead.extracted.summary, lead.extracted.confidence_score, lead.enrichment.domain_valid, lead.enrichment.is_free_email, lead.enrichment.website_live, lead.enrichment.website_status_code, lead.routing_reason, lead.raw_text, lead.created_at])].map((row) => row.map(cell).join(",")).join("\r\n");
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-${status.toLowerCase()}.csv"`, "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not export leads." }, { status: 503 });
  }
}
