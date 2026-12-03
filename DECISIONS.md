# Engineering decisions

## Architecture

Next.js App Router provides the public dashboard and Node.js route handlers in one deployment. Supabase Postgres stores leads, audit events, and the outbound webhook setting; the server uses its service-role key, while no database secret reaches the browser. Gemini extraction runs only on the server with a strict Zod schema, one bounded retry, and a safe `NEEDS_REVIEW` fallback. Domain resolution and website checks run server-side with timeouts and public-address checks. Routing is deterministic code after extraction and enrichment.

## Open decisions

- **CSV throughput:** Process up to three rows concurrently and cap uploads at 50 rows / 1 MB. Each row stores its own result/error, and the UI shows row outcomes. Public single-lead intake is also limited to 60 requests per minute per forwarded IP (per process instance).
- **Deduplication:** Normalize source text by trimming and collapsing whitespace, then store a SHA-256 fingerprint with a unique database constraint. A repeat returns the existing lead instead of duplicating it.
- **LLM reliability:** Request JSON against a schema, validate again with Zod, retry one malformed/transient result, then persist a null-filled extraction and route to review. LLM output never chooses the final route.
- **Hardening:** Keep API keys on the server; cap request, text, and CSV sizes; validate all request schemas; throttle public ingestion; and reject private, loopback, link-local, and reserved IP destinations before enrichment or webhook calls. Do not follow redirects without validating each destination.

## Failure encountered and fixed

While implementing settings persistence, the webhook URL was initially pre-serialized before passing it to Supabase's JSONB client. That would store an extra layer of quotes and return an unusable destination. The write now passes the plain string and lets the database client encode the JSONB value once.

## Two-week hardening plan

Add authenticated reviewer accounts and role-based access, durable background jobs with per-provider rate limits, stronger abuse controls and alerting, and a monitored retry queue for outbound webhook delivery.
