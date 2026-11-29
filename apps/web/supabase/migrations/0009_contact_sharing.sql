-- 0009: per-field contact sharing for mutual matches.
--
-- Adds two consent keys so each alum chooses what a connection can see:
--   share_phone    (default OFF: no row -> has_consent() is false)
--   share_linkedin (default ON: backfilled for existing profiles)
-- Email keeps its existing gate (email_intros + per-match email consent, 0003).
--
-- Idempotent: safe to re-run in the Supabase SQL Editor.

-- ---------- consents: allow the new keys ----------
alter table public.consents drop constraint if exists consents_key_check;
alter table public.consents add constraint consents_key_check check (key in (
  'sms_opt_in', 'location_detection', 'directory_visibility',
  'introductions', 'email_intros', 'yaa_sharing',
  'share_phone', 'share_linkedin'
));

-- ---------- backfill: LinkedIn on for everyone who exists today ----------
-- Phone gets no row, so existing phones become private until opted in.
insert into public.consents (profile_id, key, granted)
select p.id, 'share_linkedin', true
from public.profiles p
on conflict (profile_id, key) do nothing;

-- ---------- contact release: respect per-field sharing ----------
-- Same as 0003, plus: phone only with the other person's share_phone consent,
-- LinkedIn only with their share_linkedin consent.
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
  phone_ok boolean;
  linkedin_ok boolean;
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

  -- phone / LinkedIn: the owner's own sharing choice
  phone_ok := public.has_consent(other, 'share_phone');
  linkedin_ok := public.has_consent(other, 'share_linkedin');

  return query
    select p.full_name,
           case when email_ok then p.personal_email else null end,
           case when phone_ok then p.phone_e164 else null end,
           case when linkedin_ok then p.linkedin_url else null end
    from public.profiles p
    where p.id = other;
end $$;

revoke execute on function public.get_match_contact(uuid) from anon, public;
grant execute on function public.get_match_contact(uuid) to authenticated;
