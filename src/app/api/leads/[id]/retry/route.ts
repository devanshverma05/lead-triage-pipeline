import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { deliverLead } from "@/lib/webhook";
import type { Lead } from "@/lib/types";
import { getOutboundWebhookUrl } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { data, error } = await getSupabase().from("leads").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    if (!["AUTO_QUALIFIED", "APPROVED"].includes(data.status)) return NextResponse.json({ error: "Only qualified or approved leads can be sent." }, { status: 409 });
    const delivery = await deliverLead(data as Lead, await getOutboundWebhookUrl());
    return NextResponse.json({ delivery });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not retry webhook." }, { status: 503 });
  }
}
