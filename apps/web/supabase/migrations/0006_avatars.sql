-- Profile pictures: storage bucket + avatar_path on profiles.
-- Objects are stored as <profile_id>.jpg in a private bucket.
--
-- Read model mirrors the app's visibility rules:
--   * your own photo
--   * photos of profiles opted into directory_visibility
--   * photos of anyone you share an active match with (a match already
--     releases contact details, so the photo is a lesser disclosure)
-- Writes are restricted to the profile owner; uploads go through
-- /api/profile/avatar (server route, session-scoped client).

alter table public.profiles
  add column if not exists avatar_path text;

-- The directory view exposes the path so pages can point at /api/avatar/<id>.
create or replace view public.directory_profiles as
select
  p.id,
  p.full_name,
  p.grad_year,
  p.current_city,
  p.industry,
  p.company,
  p.role_title,
  p.linkedin_url,
  p.interests,
  p.networking_goals,
  p.avatar_path
from public.profiles p
where public.has_consent(p.id, 'directory_visibility');

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', false)
on conflict (id) do nothing;

drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects
for select to authenticated
using (
  bucket_id = 'avatars'
  and exists (
    select 1
    from public.profiles p
    where p.id::text = split_part(storage.objects.name, '.', 1)
      and (
        p.id = public.my_profile_id()
        or public.has_consent(p.id, 'directory_visibility')
        or exists (
          select 1
          from public.matches m
          where m.status in ('proposed', 'awaiting_counterpart', 'mutual')
            and (
              (m.initiator_id = p.id and m.counterpart_id = public.my_profile_id())
              or (m.counterpart_id = p.id and m.initiator_id = public.my_profile_id())
            )
        )
      )
  )
);

drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = public.my_profile_id()::text
);

drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects
for update to authenticated
using (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = public.my_profile_id()::text
)
with check (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = public.my_profile_id()::text
);

drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'avatars'
  and split_part(name, '.', 1) = public.my_profile_id()::text
);
