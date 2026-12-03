import type { EnrichmentResult, ExtractedLead, LeadStatus } from "@/lib/types";

export function routeLead(rawText: string, extracted: ExtractedLead, enrichment: EnrichmentResult): { status: LeadStatus; reason: string } {
  if (extracted.intent === "SPAM") {
    return { status: "REJECTED", reason: "The extracted intent is spam or unsolicited promotion." };
  }
  const letters = rawText.match(/[a-z]/gi)?.length ?? 0;
  const alphaRatio = letters / Math.max(rawText.length, 1);
  const hasWords = /[a-z]{3,}/i.test(rawText);
  if ((!hasWords || alphaRatio < 0.2 || rawText.trim().length < 8) && extracted.intent === "UNKNOWN") {
    return { status: "REJECTED", reason: "The input is too short or lacks meaningful text for a business request." };
  }
  if (extracted.intent === "UNKNOWN") {
    return { status: "NEEDS_REVIEW", reason: "The message does not contain a clear sales, partnership, support, or spam intent." };
  }
  if (extracted.intent === "SUPPORT") {
    return { status: "NEEDS_REVIEW", reason: "Support requests require a person to review before routing." };
  }
  if (extracted.intent !== "SALES" && extracted.intent !== "PARTNERSHIP") {
    return { status: "NEEDS_REVIEW", reason: "The message needs a person to review its intent." };
  }
  if (extracted.confidence_score < 0.75) {
    return { status: "NEEDS_REVIEW", reason: "Extraction confidence is below the 0.75 qualification threshold." };
  }
  if (!extracted.email && !extracted.contact_name) {
    return { status: "NEEDS_REVIEW", reason: "Contact information is missing." };
  }
  const businessEmailVerified = Boolean(extracted.email && !enrichment.is_free_email && enrichment.domain_valid);
  const companyWebsiteVerified = enrichment.website_live === true;
  if (businessEmailVerified || companyWebsiteVerified) {
    return {
      status: "AUTO_QUALIFIED",
      reason: businessEmailVerified
        ? "Sales or partnership intent, sufficient extraction confidence, contact information, and a valid non-free email domain were verified."
        : "Sales or partnership intent, sufficient extraction confidence, contact information, and a live company website were verified.",
    };
  }
  if (enrichment.is_free_email) return { status: "NEEDS_REVIEW", reason: "The inquiry uses a free email provider, so a reviewer must verify the business." };
  if (enrichment.enrichment_errors.length) return { status: "NEEDS_REVIEW", reason: "External verification failed; a reviewer must verify the company." };
  return { status: "NEEDS_REVIEW", reason: "Business contact or website verification is incomplete." };
}
