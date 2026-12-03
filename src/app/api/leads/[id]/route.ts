import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const supabase = getSupabase();
    const [lead, events, deliveries] = await Promise.all([
      supabase.from("leads").select("*").eq("id", id).maybeSingle(),
      supabase.from("lead_events").select("*").eq("lead_id", id).order("created_at", { ascending: true }),
      supabase.from("outbound_deliveries").select("*").eq("lead_id", id).order("created_at", { ascending: false }),
    ]);
    if (lead.error || events.error || deliveries.error) throw new Error(lead.error?.message ?? events.error?.message ?? deliveries.error?.message);
    if (!lead.data) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    return NextResponse.json({ lead: lead.data, events: events.data ?? [], deliveries: deliveries.data ?? [] });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load lead." }, { status: 503 });
  }
}
