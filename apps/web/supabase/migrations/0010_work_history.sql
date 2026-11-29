-- 0010: career progression — ordered work history on profiles.
--
-- work_history is a jsonb array of entries:
--   [{ "title": "...", "company": "...",
--      "start_year": 2021, "end_year": 2024|null }]
-- end_year null means "Present". Newest first.
--
-- Idempotent: safe to re-run in the Supabase SQL Editor.

alter table public.profiles
  add column if not exists work_history jsonb not null default '[]'::jsonb;

comment on column public.profiles.work_history is
  'Ordered career entries: [{title, company, start_year, end_year|null}], newest first';
