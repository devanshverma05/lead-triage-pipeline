export const SOURCES = ["email", "form", "dm", "transcript"] as const;
export type LeadSource = (typeof SOURCES)[number];

export const INTENTS = ["SALES", "PARTNERSHIP", "SUPPORT", "SPAM", "UNKNOWN"] as const;
export type Intent = (typeof INTENTS)[number];
export const URGENCIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const STATUSES = ["AUTO_QUALIFIED", "NEEDS_REVIEW", "REJECTED", "APPROVED"] as const;
export type LeadStatus = (typeof STATUSES)[number];

export interface ExtractedLead {
  contact_name: string | null;
  email: string | null;
  company_name: string | null;
  company_domain: string | null;
  intent: Intent;
  urgency: Urgency;
  budget: string | null;
  summary: string;
  confidence_score: number;
  missing_fields: string[];
}

export interface EnrichmentResult {
  domain_valid: boolean | null;
  is_free_email: boolean;
  website_live: boolean | null;
  website_status_code: number | null;
  website_title: string | null;
  enrichment_errors: string[];
}

export interface Lead {
  id: string;
  source: LeadSource;
  raw_text: string;
  external_id: string | null;
  fingerprint: string;
  extracted: ExtractedLead;
  enrichment: EnrichmentResult;
  status: LeadStatus;
  routing_reason: string;
  created_at: string;
  updated_at: string;
}

export interface LeadEvent {
  id: number;
  lead_id: string;
  event_type: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface OutboundDelivery {
  id: number;
  lead_id: string;
  destination: string;
  status: "DELIVERED" | "FAILED";
  status_code: number | null;
  response_body: string | null;
  error: string | null;
  attempts: number;
  created_at: string;
}
