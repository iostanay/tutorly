-- Tutorly — revision cards (private mistake-to-mastery) and Razorpay billing notes.
create table if not exists public.revision_cards (
  id            text primary key default gen_random_uuid()::text,
  owner_id      text not null,
  client_id     text,
  video_id      text check (video_id is null or video_id ~ '^[A-Za-z0-9_-]{11}$'),
  video_url     text check (video_url is null or video_url like 'https://www.youtube.com/%' or video_url like 'https://m.youtube.com/%'),
  video_title   text,
  timestamp_ms  integer check (timestamp_ms is null or timestamp_ms >= 0),
  passage       text not null,
  question      jsonb not null,
  chosen_index  integer not null check (chosen_index between 0 and 3),
  feedback      text not null default '',
  language      text not null,
  status        text not null default 'due' check (status in ('due', 'mastered')),
  attempts      integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint uq_revision_owner_client unique (owner_id, client_id)
);
create index if not exists ix_revision_owner_created on public.revision_cards (owner_id, created_at desc);
alter table public.revision_cards enable row level security;
drop policy if exists "revision: owner all" on public.revision_cards;
create policy "revision: owner all" on public.revision_cards
  for all using (auth.uid()::text = owner_id) with check (auth.uid()::text = owner_id);
drop trigger if exists trg_revision_updated on public.revision_cards;
create trigger trg_revision_updated before update on public.revision_cards for each row execute function public.set_updated_at();

-- entitlements.source now carries "razorpay:<plan>" or "razorpay:<event>"; billing_events.event_id is
-- "rzp_<x-razorpay-event-id>" or a derived "rzp_<event>_<subscription>_<created_at>" key.
