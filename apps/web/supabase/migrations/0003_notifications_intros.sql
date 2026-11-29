-- M7: in-app notifications + agent-facilitated email introductions.
-- Idempotent — safe to re-run in the SQL Editor.

-- ---------- notifications ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  link text not null default '/connect',
  match_id uuid references public.matches(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_profile_idx
  on public.notifications(profile_id, read_at);

alter table public.notifications enable row level security;

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select using (profile_id = public.my_profile_id());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update using (profile_id = public.my_profile_id())
  with check (profile_id = public.my_profile_id());

-- no insert policy: notifications are written by the service role only.

-- ---------- consents: allow the new email_intros key ----------
alter table public.consents drop constraint if exists consents_key_check;
alter table public.consents add constraint consents_key_check check (key in (
  'sms_opt_in', 'location_detection', 'directory_visibility',
  'introductions', 'email_intros', 'yaa_sharing'
));

-- ---------- per-match email consent ----------
alter table public.matches
  add column if not exists initiator_email_consent text not null default 'pending'
    check (initiator_email_consent in ('pending','granted','declined'));
alter table public.matches
  add column if not exists counterpart_email_consent text not null default 'pending'
    check (counterpart_email_consent in ('pending','granted','declined'));

-- ---------- introductions (one per match) ----------
create table if not exists public.introductions (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches(id) on delete cascade,
  status text not null default 'pending' check (status in
    ('pending','simulated','send_failed','sent','replied','meeting_arranged','meeting_confirmed')),
  provider_email_id text,
  idempotency_key text,
  reply_token text not null default encode(gen_random_bytes(12), 'hex'),
  subject text not null default '',
  body_text text not null default '',
  initiator_met_at timestamptz,
  counterpart_met_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists introductions_reply_token_idx
  on public.introductions(reply_token);

alter table public.introductions enable row level security;
-- no client policies: read server-side only, joined to participant matches.

-- ---------- intro_messages: private correspondence ----------
create table if not exists public.intro_messages (
  id bigint generated always as identity primary key,
  introduction_id uuid not null references public.introductions(id) on delete cascade,
  provider_email_id text not null unique,
  direction text not null check (direction in ('inbound','outbound')),
  from_email text not null,
  subject text,
  body_text text,
  classification text,
  replies_to_id bigint references public.intro_messages(id),
  received_at timestamptz not null default now()
);

create unique index if not exists intro_messages_replies_to_key
  on public.intro_messages(replies_to_id) where replies_to_id is not null;

alter table public.intro_messages enable row level security;
-- zero client policies: private correspondence is never client-readable
-- and never exported to YAA reporting.

-- ---------- contact release: gate email on dual email consent ----------
-- personal_email is returned only when BOTH participants granted per-match
-- email consent AND both hold the global email_intros consent. Declining
-- email consent must not leak email through this fallback either.
create or replace function public.get_match_contact(p_match_id uuid)
returns table (
  full_name text,
  personal_email text,
  phone_e164 text,
  linkedin_url text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m public.matches%rowtype;
  caller uuid;
  other uuid;
  email_ok boolean;
begin
  caller := public.my_profile_id();
  if caller is null then
    return;
  end if;

  select * into m from public.matches where id = p_match_id;
  if not found or m.status <> 'mutual' then
    return;
  end if;
  if caller <> m.initiator_id and caller <> m.counterpart_id then
    return;
  end if;

  other := case when m.initiator_id = caller
                then m.counterpart_id else m.initiator_id end;

  -- email released only under dual per-match consent + dual global consent
  email_ok := m.initiator_email_consent = 'granted'
              and m.counterpart_email_consent = 'granted'
              and public.has_consent(m.initiator_id, 'email_intros')
              and public.has_consent(m.counterpart_id, 'email_intros');

  return query
    select p.full_name,
           case when email_ok then p.personal_email else null end,
           p.phone_e164,
           p.linkedin_url
    from public.profiles p
    where p.id = other;
end $$;
