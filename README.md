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

The dashboard and ingest endpoint are intentionally open as required by the assignment. Keep service credentials in server environment variables; never use a `NEXT_PUBLIC_` prefix for secrets.

## Public webhook API

```bash
curl -X POST "$APP_URL/api/ingest" \
  -H "Content-Type: application/json" \
  -d '{"source":"email","raw_text":"Hi, I am Rohan from Acme Logistics (rohan@acmelogistics.io). We need invoice automation next month."}'
```

The live URL will replace `$APP_URL` after deployment.

## Batch behavior

CSV uploads require `source` and `raw_text` columns; `external_id` is optional. Rows are processed with bounded concurrency and failures stay attached to their row rather than stopping the batch. Exact duplicate raw inputs are deduplicated across channels.

## Project notes

- Architecture and trade-offs: [`DECISIONS.md`](DECISIONS.md)
- Database schema: [`supabase/schema.sql`](supabase/schema.sql)
- Required deployment secrets and setup will be documented here as the project is completed.
