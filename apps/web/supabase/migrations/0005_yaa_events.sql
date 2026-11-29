-- M9: real YAA event ingestion. Existing rows keep source='seed'; synced
-- events carry source='yaa' with source_ref = canonical event URL, which is
-- also the dedupe/upsert key.
alter table public.events
  add column if not exists source text not null default 'seed',
  add column if not exists source_ref text,
  add column if not exists ends_at timestamptz,
  add column if not exists tz text,
  add column if not exists is_online boolean not null default false,
  add column if not exists categories text[] not null default '{}',
  add column if not exists synced_at timestamptz;

-- One row per (source, source_ref) — upsert target for the YAA sync.
-- Seed rows have NULL source_ref; NULLs never conflict.
create unique index if not exists events_source_ref_key
  on public.events (source, source_ref);
