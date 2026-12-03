import { getSupabase } from "@/lib/supabase";
import { validatePublicWebhookUrl } from "@/lib/webhook";

const SETTING_KEY = "outbound_webhook_url";

export async function getOutboundWebhookUrl(): Promise<string> {
  const { data, error } = await getSupabase().from("app_settings").select("value").eq("key", SETTING_KEY).maybeSingle();
  if (error) throw new Error(`Could not load settings: ${error.message}`);
  const configured = typeof data?.value === "string" ? data.value : "";
  return typeof data?.value === "string" ? configured : process.env.OUTBOUND_WEBHOOK_URL || "";
}

export async function saveOutboundWebhookUrl(value: string): Promise<void> {
  const normalized = value.trim();
  if (normalized) await validatePublicWebhookUrl(normalized);
  const { error } = await getSupabase().from("app_settings").upsert({ key: SETTING_KEY, value: normalized, updated_at: new Date().toISOString() });
  if (error) throw new Error(`Could not save settings: ${error.message}`);
}
