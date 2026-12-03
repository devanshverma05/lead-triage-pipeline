import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { getSupabase } from "@/lib/supabase";
import { recordEvent } from "@/lib/audit";
import type { Lead } from "@/lib/types";

function publicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 203 && b === 0));
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return publicAddress(lower.slice(7));
    return !(lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || lower.startsWith("ff"));
  }
  return false;
}

export async function validatePublicWebhookUrl(value: string): Promise<URL> {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) throw new Error("Webhook URL must be a public HTTP(S) URL without credentials or fragments.");
  if ((url.protocol === "https:" && url.port && url.port !== "443") || (url.protocol === "http:" && url.port && url.port !== "80")) throw new Error("Webhook URL must use the standard HTTP or HTTPS port.");
  if (net.isIP(url.hostname) || url.hostname === "localhost" || !url.hostname.includes(".")) throw new Error("Webhook URL must use a public DNS hostname.");
  const records = await Promise.race([
    dns.lookup(url.hostname, { all: true, verbatim: true }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Webhook DNS lookup timed out")), 4_000)),
  ]);
  if (!records.length || records.some((record) => !publicAddress(record.address))) throw new Error("Webhook hostname resolves to a private or unsafe address.");
  return url;
}

function postToWebhook(url: URL, body: string): Promise<{ status: number; response: string }> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const records = dns.lookup(url.hostname, { all: true, verbatim: true });
    void records.then((addresses) => {
      if (!addresses.length || addresses.some((record) => !publicAddress(record.address))) throw new Error("Webhook hostname resolved to an unsafe address");
      const address = addresses.find((record) => record.family === 4) ?? addresses[0];
      const request = client.request({
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "LeadTriagePipeline/1.0" },
        timeout: 5_000,
        lookup: (_host, _options, callback) => callback(null, address.address, address.family),
      }, (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= 16_384) chunks.push(chunk);
          else response.destroy();
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, response: Buffer.concat(chunks).toString("utf8").slice(0, 16_384) }));
      });
      request.on("timeout", () => request.destroy(new Error("Webhook timed out")));
      request.on("error", reject);
      request.end(body);
    }).catch(reject);
  });
}

export async function deliverLead(lead: Lead, destination?: string): Promise<{ delivered: boolean; status_code: number | null; error: string | null }> {
  const url = destination || process.env.OUTBOUND_WEBHOOK_URL || "";
  if (!url) {
    const error = "No outbound webhook URL is configured";
    await persistDelivery(lead.id, "", "FAILED", null, "", error);
    return { delivered: false, status_code: null, error };
  }
  try {
    const safeUrl = await validatePublicWebhookUrl(url);
    const result = await postToWebhook(safeUrl, JSON.stringify(lead));
    const delivered = result.status >= 200 && result.status < 300;
    const error = delivered ? null : `Webhook returned HTTP ${result.status}`;
    await persistDelivery(lead.id, safeUrl.toString(), delivered ? "DELIVERED" : "FAILED", result.status, result.response, error);
    return { delivered, status_code: result.status, error };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : "Webhook delivery failed";
    await persistDelivery(lead.id, url, "FAILED", null, "", error);
    return { delivered: false, status_code: null, error };
  }
}

async function persistDelivery(leadId: string, destination: string, status: "DELIVERED" | "FAILED", statusCode: number | null, responseBody: string, error: string | null) {
  const { data: previous } = await getSupabase().from("outbound_deliveries").select("attempts").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { error: insertError } = await getSupabase().from("outbound_deliveries").insert({ lead_id: leadId, destination, status, status_code: statusCode, response_body: responseBody, error, attempts: (previous?.attempts ?? 0) + 1 });
  if (insertError) throw new Error(`Could not persist webhook attempt: ${insertError.message}`);
  await recordEvent(leadId, "webhook_delivery", { status, status_code: statusCode, error, destination: destination ? new URL(destination).origin : null });
}
