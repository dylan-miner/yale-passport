-- Fix: avatars_read joined public.profiles directly, which evaluates under the
-- caller's RLS. Users can't select other profiles' rows (directory access is
-- via the view), so cross-user photos always failed the policy and 404'd —
-- only your own avatar worked. Moving the check into a security-definer
-- helper so the profiles/matches lookups run with definer rights; auth.uid()
-- still resolves the caller, so the same three rules apply.

create or replace function public.avatar_readable(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id::text = split_part(object_name, '.', 1)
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
  );
$$;

drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects
for select to authenticated
using (
  bucket_id = 'avatars'
  and public.avatar_readable(storage.objects.name)
);
