import { NextResponse } from "next/server";
import { z } from "zod";
import { getOutboundWebhookUrl, saveOutboundWebhookUrl } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try { return NextResponse.json({ outbound_webhook_url: await getOutboundWebhookUrl() }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load settings." }, { status: 503 }); }
}

export async function POST(request: Request) {
  try {
    const parsed = z.object({ outbound_webhook_url: z.string().trim().max(2000) }).safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid settings payload." }, { status: 400 });
    await saveOutboundWebhookUrl(parsed.data.outbound_webhook_url);
    return NextResponse.json({ outbound_webhook_url: parsed.data.outbound_webhook_url.trim() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save settings." }, { status: 400 });
  }
}
