import { z } from "zod";
import { INTENTS, SOURCES, URGENCIES, type ExtractedLead } from "@/lib/types";

export const extractionSchema = z.object({
  contact_name: z.string().trim().min(1).nullable(),
  email: z.string().trim().email().nullable(),
  company_name: z.string().trim().min(1).nullable(),
  company_domain: z.string().trim().min(1).nullable(),
  intent: z.enum(INTENTS),
  urgency: z.enum(URGENCIES),
  budget: z.string().trim().min(1).nullable(),
  summary: z.string().trim().min(1).max(500),
  confidence_score: z.number().min(0).max(1),
  missing_fields: z.array(z.string().trim().min(1)).max(20),
});

export const ingestSchema = z.object({
  source: z.enum(SOURCES).default("form"),
  raw_text: z.string().trim().min(1).max(10_000),
  external_id: z.string().trim().max(200).nullable().optional(),
});

export const reviewSchema = z.object({
  action: z.enum(["approve", "reject", "edit"]),
  extracted: extractionSchema.optional(),
  reason: z.string().trim().max(500).optional(),
});

export type ParsedExtraction = z.infer<typeof extractionSchema>;

export function fallbackExtraction(rawText: string): ExtractedLead {
  const email = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
  const domainFromEmail = email?.split("@")[1]?.toLowerCase() ?? null;
  const urlDomain = rawText.match(/\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i)?.[1] ?? null;
  const companyDomain = urlDomain ?? (domainFromEmail && !FREE_EMAIL_DOMAINS.has(domainFromEmail) ? domainFromEmail : null);
  return {
    contact_name: null,
    email,
    company_name: null,
    company_domain: companyDomain,
    intent: "UNKNOWN",
    urgency: "LOW",
    budget: null,
    summary: rawText.slice(0, 240),
    confidence_score: 0,
    missing_fields: ["contact_name", "company_name", "intent"],
  };
}

export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com",
  "live.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com",
  "mail.com", "yandex.com", "zoho.com",
]);

export function withComputedMissingFields(value: ParsedExtraction): ExtractedLead {
  const companyDomain = value.company_domain ?? (value.email && !FREE_EMAIL_DOMAINS.has(value.email.split("@")[1]?.toLowerCase() ?? "")
    ? value.email.split("@")[1].toLowerCase()
    : null);
  const missing: string[] = [];
  if (!value.contact_name) missing.push("contact_name");
  if (!value.email) missing.push("email");
  if (!value.company_name) missing.push("company_name");
  if (!companyDomain) missing.push("company_domain");
  if (!value.budget) missing.push("budget");
  return { ...value, company_domain: companyDomain, missing_fields: missing };
}
