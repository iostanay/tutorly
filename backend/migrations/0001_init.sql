-- Tutorly — initial schema for Supabase/PostgreSQL.
-- Apply with: supabase db push   (or psql "$DATABASE_URL" -f migrations/0001_init.sql)
--
-- Ownership model
--   * The FastAPI backend connects with its own database role (the connection string in
--     DATABASE_URL) and derives the owner id from a verified Supabase JWT. Every query it
--     issues filters on owner_id (see app/routers/notes.py). It never trusts a client-supplied
--     owner id.
--   * Row-level security is enabled on every user table so that any *other* client that
--     reaches the database through PostgREST/supabase-js with a user JWT can only see its own
--     rows (auth.uid() = owner_id). The backend role is NOT the service role; grant it the
--     minimum below.

create extension if not exists "pgcrypto";

-- ---------- profiles ----------
create table if not exists public.profiles (
  id          text primary key,            -- auth.users.id (uuid as text, matches backend model)
  email       text,
  tier        text not null default 'free' check (tier in ('free', 'premium')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles: owner read" on public.profiles;
create policy "profiles: owner read" on public.profiles for select using (auth.uid()::text = id);
drop policy if exists "profiles: owner update" on public.profiles;
create policy "profiles: owner update" on public.profiles for update using (auth.uid()::text = id) with check (auth.uid()::text = id and tier = (select tier from public.profiles p where p.id = auth.uid()::text));

-- ---------- notes ----------
create table if not exists public.notes (
  id              text primary key default gen_random_uuid()::text,
  owner_id        text not null,
  client_id       text,
  video_id        text check (video_id is null or video_id ~ '^[A-Za-z0-9_-]{11}$'),
  video_url       text check (video_url is null or video_url like 'https://www.youtube.com/%' or video_url like 'https://m.youtube.com/%'),
  video_title     text,
  timestamp_ms    integer check (timestamp_ms is null or timestamp_ms >= 0),
  original_text   text not null,
  translated_text text,
  explanation     text,
  language        text not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint uq_notes_owner_client unique (owner_id, client_id)
);
create index if not exists ix_notes_owner_created on public.notes (owner_id, created_at desc);
alter table public.notes enable row level security;
drop policy if exists "notes: owner all" on public.notes;
create policy "notes: owner all" on public.notes
  for all using (auth.uid()::text = owner_id) with check (auth.uid()::text = owner_id);

-- ---------- quiz attempts ----------
create table if not exists public.quiz_attempts (
  id          text primary key default gen_random_uuid()::text,
  owner_id    text not null,
  video_id    text,
  language    text not null,
  score       integer not null check (score >= 0),
  total       integer not null check (total >= 1),
  answers     jsonb not null default '[]'::jsonb,
  questions   jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists ix_quiz_attempts_owner on public.quiz_attempts (owner_id, created_at desc);
alter table public.quiz_attempts enable row level security;
drop policy if exists "quiz_attempts: owner all" on public.quiz_attempts;
create policy "quiz_attempts: owner all" on public.quiz_attempts
  for all using (auth.uid()::text = owner_id) with check (auth.uid()::text = owner_id);

-- ---------- translation cache (no personal data; backend-only) ----------
create table if not exists public.translation_cache (
  cache_key        text primary key,
  source_language  text,
  target_language  text not null,
  provider         text not null,
  model            text,
  translated_text  text not null,
  created_at       timestamptz not null default now(),
  hits             integer not null default 0
);
alter table public.translation_cache enable row level security;  -- no policies: invisible to end-user roles

-- ---------- usage ledger (backend-only) ----------
create table if not exists public.usage_events (
  id               text primary key default gen_random_uuid()::text,
  subject          text not null,
  request_id       text not null,
  kind             text not null,
  period           text not null,
  translate_chars  integer not null default 0,
  ai_requests      integer not null default 0,
  provider_tokens  integer,
  succeeded        boolean not null default true,
  created_at       timestamptz not null default now(),
  constraint uq_usage_subject_request unique (subject, request_id)
);
create index if not exists ix_usage_subject_period on public.usage_events (subject, period);
alter table public.usage_events enable row level security;

-- ---------- entitlements + billing events (backend-only) ----------
create table if not exists public.entitlements (
  id            text primary key default gen_random_uuid()::text,
  owner_id      text not null,
  tier          text not null check (tier in ('free', 'premium')),
  source        text not null,
  external_ref  text,
  valid_until   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists ix_entitlements_owner on public.entitlements (owner_id, created_at desc);
alter table public.entitlements enable row level security;
drop policy if exists "entitlements: owner read" on public.entitlements;
create policy "entitlements: owner read" on public.entitlements for select using (auth.uid()::text = owner_id);

create table if not exists public.billing_events (
  event_id      text primary key,
  provider      text not null,
  event_type    text not null,
  payload       jsonb not null,
  processed_at  timestamptz not null default now()
);
alter table public.billing_events enable row level security;

-- ---------- updated_at triggers ----------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists trg_notes_updated on public.notes;
create trigger trg_notes_updated before update on public.notes for each row execute function public.set_updated_at();
drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- ---------- backend role ----------
-- Create a dedicated role for the FastAPI backend (replace the password; keep it out of git):
--   create role tutorly_api login password '<strong password>';
--   grant usage on schema public to tutorly_api;
--   grant select, insert, update, delete on all tables in schema public to tutorly_api;
--   alter role tutorly_api bypassrls;   -- the backend enforces ownership itself (see tests/test_notes.py)
-- Do NOT use the service_role key or the postgres superuser in DATABASE_URL.
