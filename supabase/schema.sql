create extension if not exists pgcrypto;

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  raw_text text not null,
  external_id text,
  fingerprint text not null unique,
  extracted jsonb not null,
  enrichment jsonb not null,
  status text not null check (status in ('AUTO_QUALIFIED', 'NEEDS_REVIEW', 'REJECTED', 'APPROVED')),
  routing_reason text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leads_status_created_idx on public.leads (status, created_at desc);
create index if not exists leads_email_idx on public.leads ((extracted->>'email'));

create table if not exists public.lead_events (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads(id) on delete cascade,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists lead_events_lead_created_idx on public.lead_events (lead_id, created_at);

create table if not exists public.outbound_deliveries (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads(id) on delete cascade,
  destination text not null,
  status text not null check (status in ('DELIVERED', 'FAILED')),
  status_code integer,
  response_body text,
  error text,
  attempts integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists outbound_deliveries_lead_created_idx on public.outbound_deliveries (lead_id, created_at desc);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- The public application deliberately has no login. Only its server-side service role
-- can access these tables; never create anon/authenticated policies for lead data.
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
alter table public.outbound_deliveries enable row level security;
alter table public.app_settings enable row level security;

-- The application accesses these tables only through its server-side secret key.
-- RLS remains enabled, while the service role receives the table privileges it needs.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- Keep future tables and identity sequences accessible to the server role as well.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
