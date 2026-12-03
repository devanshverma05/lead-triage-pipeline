import Papa from "papaparse";
import { NextResponse } from "next/server";
import { SOURCES } from "@/lib/types";
import { createLead } from "@/lib/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface BatchRow { row: number; status: "PENDING" | "CREATED" | "DUPLICATE" | "FAILED"; lead_id?: string; error?: string; }

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Select a CSV file." }, { status: 400 });
    if (file.size > 1_000_000) return NextResponse.json({ error: "CSV must be smaller than 1 MB." }, { status: 413 });
    const parsed = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.trim().toLowerCase() });
    const fields = parsed.meta.fields ?? [];
    if (!fields.includes("source") || !fields.includes("raw_text")) return NextResponse.json({ error: "CSV headers must include source and raw_text. external_id is optional." }, { status: 400 });
    if (parsed.data.length > 50) return NextResponse.json({ error: "A batch can contain at most 50 non-empty rows." }, { status: 413 });
    const rows: BatchRow[] = parsed.data.map((_, index) => ({ row: index + 2, status: "PENDING" }));
    let cursor = 0;
    const worker = async () => {
      while (cursor < parsed.data.length) {
        const index = cursor++;
        const row = parsed.data[index];
        const result = rows[index];
        const text = row.raw_text?.trim();
        const source = row.source?.trim().toLowerCase();
        if (!text) { result.status = "FAILED"; result.error = "raw_text is empty."; continue; }
        if (!source || !SOURCES.includes(source as (typeof SOURCES)[number])) { result.status = "FAILED"; result.error = `source must be one of: ${SOURCES.join(", ")}.`; continue; }
        if (text.length > 10_000) { result.status = "FAILED"; result.error = "raw_text exceeds the 10,000 character limit."; continue; }
        const parseError = parsed.errors.find((error) => error.row === index + 1);
        if (parseError) { result.status = "FAILED"; result.error = `CSV parse error: ${parseError.message}`; continue; }
        try {
          const created = await createLead({ source: source as (typeof SOURCES)[number], raw_text: text, external_id: row.external_id?.trim() || null });
          result.status = created.duplicate ? "DUPLICATE" : "CREATED";
          result.lead_id = created.lead.id;
        } catch (error) {
          result.status = "FAILED";
          result.error = error instanceof Error ? error.message : "Row processing failed.";
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, parsed.data.length) }, () => worker()));
    return NextResponse.json({ total: rows.length, rows });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not process CSV." }, { status: 400 });
  }
}
