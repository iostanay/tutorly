-- Prepaid credits ledger (balance = SUM(delta) per subject). Append-only; unique per (subject, reason, ref)
-- so retried charges and re-delivered payment webhooks never double-count.
create table if not exists credit_ledger (
  id text primary key,
  subject text not null,
  delta integer not null,
  reason text not null,          -- trial | purchase | explain | practice | quiz | translate | admin
  ref text not null,             -- request id, payment id, or 'once'
  created_at timestamptz not null default now(),
  unique (subject, reason, ref)
);
create index if not exists credit_ledger_subject_idx on credit_ledger (subject);
-- Only the backend (service role / tutorly_api) touches this table; no RLS policies for end users.
alter table credit_ledger enable row level security;
