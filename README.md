# Messy Lead Intake & Triage Pipeline

A login-free lead intake dashboard and public webhook API for the CSX Winter Internship project. The app accepts individual leads, CSV batches, and `POST /api/ingest` requests; extracts structured fields with Gemini; verifies company domains; routes leads deterministically; and records a trace for review and webhook delivery.

## Stack

- Next.js App Router (UI and Node.js API)
- Supabase Postgres for persistent leads, traces, and settings
- Gemini API for schema-constrained extraction
- DNS and HTTP checks performed by the backend

## Local setup

1. Install Node.js 20.9 or newer and pnpm.
2. Copy `.env.example` to `.env.local` and fill in Supabase and Gemini values.
3. Create the database tables using [`supabase/schema.sql`](supabase/schema.sql).
4. Run `pnpm install` and `pnpm dev`.

## Free-tier deployment

1. Create a Supabase project and run `supabase/schema.sql` in its SQL Editor.
2. Import this GitHub repository into Vercel. Vercel detects Next.js automatically.
3. Add these variables to the Vercel project for Production and Preview: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `GEMINI_MODEL` (`gemini-3.5-flash-lite`). Add `OUTBOUND_WEBHOOK_URL` only if you want a default destination.
4. Deploy `main`, then use the resulting public URL for evaluation. Keep all keys in the host's encrypted environment settings; only the Supabase URL is public configuration.

The Supabase Free plan includes a 500 MB database, but can pause a project after a week of low activity. Vercel's free Hobby plan is for personal, non-commercial projects; this course assignment fits that use. Check current provider limits before relying on the deployment beyond evaluation.

The dashboard and ingest endpoint are intentionally open as required by the assignment. Keep service credentials in server environment variables; never use a `NEXT_PUBLIC_` prefix for secrets.

## Public webhook API

```bash
export APP_URL="https://your-deployment.vercel.app"
curl -X POST "$APP_URL/api/ingest" \
  -H "Content-Type: application/json" \
  -d '{"source":"email","raw_text":"Hi, I am Rohan from Acme Logistics (rohan@acmelogistics.io). We need invoice automation next month."}'
```

Replace `your-deployment.vercel.app` with the live host URL after deployment.

## Batch behavior

CSV uploads require `source` and `raw_text` columns; `external_id` is optional. The browser processes up to three rows concurrently through the public ingest endpoint and shows row-by-row status. Each row has its own request timeout and failure does not stop the remaining rows. Exact duplicate raw inputs are deduplicated across channels.

## Project notes

- Architecture and trade-offs: [`DECISIONS.md`](DECISIONS.md)
- Database schema: [`supabase/schema.sql`](supabase/schema.sql)
- Required deployment secrets and setup will be documented here as the project is completed.
