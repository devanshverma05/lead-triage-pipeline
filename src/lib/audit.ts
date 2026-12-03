import { getSupabase } from "@/lib/supabase";

export async function recordEvent(leadId: string, eventType: string, details: Record<string, unknown> = {}) {
  const { error } = await getSupabase().from("lead_events").insert({ lead_id: leadId, event_type: eventType, details });
  if (error) throw new Error(`Could not write audit event: ${error.message}`);
}
