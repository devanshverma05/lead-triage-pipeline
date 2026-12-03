import { NextResponse } from "next/server";
import { reviewSchema } from "@/lib/validation";
import { getSupabase } from "@/lib/supabase";
import { deliverLead } from "@/lib/webhook";
import { recordEvent } from "@/lib/audit";
import type { Lead } from "@/lib/types";
import { withComputedMissingFields } from "@/lib/validation";
import { getOutboundWebhookUrl } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid review action.", details: parsed.error.flatten().fieldErrors }, { status: 400 });
    const supabase = getSupabase();
    const { data: current, error: getError } = await supabase.from("leads").select("*").eq("id", id).maybeSingle();
    if (getError) throw new Error(getError.message);
    if (!current) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    if (current.status !== "NEEDS_REVIEW" && parsed.data.action !== "edit") return NextResponse.json({ error: "Only leads in NEEDS_REVIEW can be approved or rejected." }, { status: 409 });

    const status = parsed.data.action === "approve" ? "APPROVED" : parsed.data.action === "reject" ? "REJECTED" : current.status;
    const extracted = parsed.data.extracted ? withComputedMissingFields(parsed.data.extracted) : current.extracted;
    const reason = parsed.data.reason?.trim() || current.routing_reason;
    const { data: updated, error } = await supabase.from("leads").update({ status, extracted, routing_reason: reason, updated_at: new Date().toISOString() }).eq("id", id).select("*").single();
    if (error || !updated) throw new Error(error?.message ?? "Could not update lead.");
    await recordEvent(id, parsed.data.action === "edit" ? "fields_edited" : `review_${parsed.data.action}`, { status, reason, extracted });
    let delivery = null;
    if (parsed.data.action === "approve") delivery = await deliverLead(updated as Lead, await getOutboundWebhookUrl());
    return NextResponse.json({ lead: updated, delivery });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save review action." }, { status: 503 });
  }
}
