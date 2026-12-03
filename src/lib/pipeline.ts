import { createHash } from "node:crypto";
import { getSupabase } from "@/lib/supabase";
import { extractLead } from "@/lib/extract";
import { enrichLead } from "@/lib/enrich";
import { routeLead } from "@/lib/routing";
import { deliverLead } from "@/lib/webhook";
import { recordEvent } from "@/lib/audit";
import { getOutboundWebhookUrl } from "@/lib/settings";
import type { Lead, LeadSource } from "@/lib/types";

export interface IngestInput {
  source: LeadSource;
  raw_text: string;
  external_id?: string | null;
}

export async function createLead(input: IngestInput): Promise<{ lead: Lead; duplicate: boolean }> {
  const normalized = input.raw_text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const fingerprint = createHash("sha256").update(normalized).digest("hex");
  const supabase = getSupabase();
  const existing = await supabase.from("leads").select("*").eq("fingerprint", fingerprint).maybeSingle();
  if (existing.error) throw new Error(`Could not check for duplicate lead: ${existing.error.message}`);
  if (existing.data) {
    await recordEvent(existing.data.id, "duplicate_received", { source: input.source, external_id: input.external_id ?? null });
    return { lead: existing.data as Lead, duplicate: true };
  }

  const extraction = await extractLead(input.raw_text);
  const enrichment = await enrichLead(extraction.extracted);
  const routing = routeLead(input.raw_text, extraction.extracted, enrichment);
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("leads").insert({
    source: input.source,
    raw_text: input.raw_text,
    external_id: input.external_id ?? null,
    fingerprint,
    extracted: extraction.extracted,
    enrichment,
    status: routing.status,
    routing_reason: routing.reason,
    updated_at: now,
  }).select("*").single();
  if (error?.code === "23505") {
    const duplicate = await supabase.from("leads").select("*").eq("fingerprint", fingerprint).single();
    if (duplicate.error) throw new Error(`Lead was duplicated concurrently: ${duplicate.error.message}`);
    await recordEvent(duplicate.data.id, "duplicate_received", { source: input.source, external_id: input.external_id ?? null });
    return { lead: duplicate.data as Lead, duplicate: true };
  }
  if (error || !data) throw new Error(`Could not persist lead: ${error?.message ?? "empty database response"}`);

  const lead = data as Lead;
  const { error: eventError } = await supabase.from("lead_events").insert([
    { lead_id: lead.id, event_type: "ingested", details: { source: input.source, external_id: input.external_id ?? null, received_at: now } },
    { lead_id: lead.id, event_type: "extracted", details: { extracted: extraction.extracted, used_fallback: extraction.used_fallback, errors: extraction.errors } },
    { lead_id: lead.id, event_type: "enriched", details: enrichment },
    { lead_id: lead.id, event_type: "routed", details: { status: routing.status, reason: routing.reason } },
  ]);
  if (eventError) throw new Error(`Lead was saved but its audit trace could not be recorded: ${eventError.message}`);

  if (lead.status === "AUTO_QUALIFIED") await deliverLead(lead, await getOutboundWebhookUrl());
  return { lead, duplicate: false };
}
