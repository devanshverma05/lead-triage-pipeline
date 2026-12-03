import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILTERS = new Set(["ALL", "AUTO_QUALIFIED", "NEEDS_REVIEW", "APPROVED", "REJECTED"]);

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const filter = (url.searchParams.get("status") ?? "ALL").toUpperCase();
    if (!FILTERS.has(filter)) return NextResponse.json({ error: "Invalid status filter." }, { status: 400 });
    let query = getSupabase().from("leads").select("*").order("created_at", { ascending: false }).limit(250);
    if (filter !== "ALL") query = query.eq("status", filter);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return NextResponse.json({ leads: data ?? [] });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load leads." }, { status: 503 });
  }
}
