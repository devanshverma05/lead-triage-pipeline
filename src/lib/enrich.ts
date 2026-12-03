import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { FREE_EMAIL_DOMAINS } from "@/lib/validation";
import type { EnrichmentResult, ExtractedLead } from "@/lib/types";

const DNS_TIMEOUT_MS = 3_000;
const WEBSITE_TIMEOUT_MS = 4_000;
const MAX_HTML_BYTES = 512 * 1024;

function isPublicIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51) ||
      (a === 203 && b === 0));
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPublicIp(lower.slice(7));
    return !(lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") ||
      lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || lower.startsWith("ff"));
  }
  return false;
}

function cleanDomain(value: string): string | null {
  const candidate = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!candidate || candidate.length > 253 || candidate.includes("/") || candidate.includes("@") || candidate.includes(":")) return null;
  const host = candidate.startsWith("www.") ? candidate.slice(4) : candidate;
  if (net.isIP(host) || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)) return null;
  return host;
}

async function lookupPublic(domain: string): Promise<Array<{ address: string; family: number }>> {
  const records = await Promise.race([
    dns.lookup(domain, { all: true, verbatim: true }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DNS lookup timed out")), DNS_TIMEOUT_MS)),
  ]);
  if (!records.length || records.some((record) => !isPublicIp(record.address))) throw new Error("Domain resolves to an unsafe or unavailable IP address");
  return records;
}

function requestWebsite(domain: string, records: Array<{ address: string; family: number }>, useHttps: boolean): Promise<{ status: number; title: string | null }> {
  return new Promise((resolve, reject) => {
    const protocol = useHttps ? "https:" : "http:";
    const client = useHttps ? https : http;
    const request = client.request({
      protocol,
      hostname: domain,
      path: "/",
      method: "GET",
      headers: { "User-Agent": "LeadTriageBot/1.0 (+website verification)", Accept: "text/html,application/xhtml+xml" },
      timeout: WEBSITE_TIMEOUT_MS,
      lookup: (_hostname, _options, callback) => {
        const address = records.find((record) => record.family === 4) ?? records[0];
        callback(null, address.address, address.family);
      },
    }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        response.resume();
        resolve({ status, title: null });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= MAX_HTML_BYTES) chunks.push(chunk);
        else response.destroy(new Error("Website response exceeded size limit"));
      });
      response.on("end", () => {
        const html = Buffer.concat(chunks).toString("utf8");
        const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
        const title = match?.[1]?.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 200) || null;
        resolve({ status, title });
      });
    });
    request.on("timeout", () => request.destroy(new Error("Website check timed out")));
    request.on("error", reject);
    request.end();
  });
}

export async function enrichLead(extracted: ExtractedLead): Promise<EnrichmentResult> {
  const errors: string[] = [];
  const emailDomain = extracted.email?.split("@")[1]?.toLowerCase() ?? null;
  const isFreeEmail = emailDomain ? FREE_EMAIL_DOMAINS.has(emailDomain) : false;
  let domainValid: boolean | null = null;
  let websiteLive: boolean | null = null;
  let websiteStatus: number | null = null;
  let websiteTitle: string | null = null;

  if (emailDomain) {
    try {
      const mx = await Promise.race([
        dns.resolveMx(emailDomain),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Email DNS lookup timed out")), DNS_TIMEOUT_MS)),
      ]);
      domainValid = mx.length > 0;
    } catch (error) {
      domainValid = false;
      errors.push(`Email domain verification: ${error instanceof Error ? error.message : "lookup failed"}`);
    }
  }

  const companyDomain = extracted.company_domain ? cleanDomain(extracted.company_domain) : null;
  if (extracted.company_domain && !companyDomain) errors.push("Company website check: invalid company domain");
  if (companyDomain) {
    try {
      const records = await lookupPublic(companyDomain);
      let result: { status: number; title: string | null };
      try { result = await requestWebsite(companyDomain, records, true); }
      catch { result = await requestWebsite(companyDomain, records, false); }
      websiteStatus = result.status;
      websiteLive = result.status >= 200 && result.status < 400;
      websiteTitle = result.title;
    } catch (error) {
      websiteLive = false;
      errors.push(`Company website check: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  return {
    domain_valid: domainValid,
    is_free_email: isFreeEmail,
    website_live: websiteLive,
    website_status_code: websiteStatus,
    website_title: websiteTitle,
    enrichment_errors: errors,
  };
}
