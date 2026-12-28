-- Have the owner sign in once. Replace the two example UUIDs with the
-- aquarium's s value and the owner's user_id from public.lc_members.
-- Only assign an unowned aquarium from before tank keys. Keep its protection.
insert into public.lc_tanks (id, owner, protected)
select '00000000-0000-4000-8000-000000000001'::uuid, user_id, true
from public.lc_members
where user_id = '00000000-0000-4000-8000-000000000002'::uuid
on conflict (id) do update set owner = excluded.owner
where lc_tanks.owner is null and lc_tanks.key_hash is null;
