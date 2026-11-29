-- Optional pronouns on profiles — used by the concierge (email intros,
-- replies) so alumni are addressed correctly. NULL = use they/them.
alter table public.profiles
  add column if not exists pronouns text;
