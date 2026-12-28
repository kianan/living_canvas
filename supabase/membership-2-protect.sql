-- Protect every aquarium that has drawings and no owner (member-05).
-- Changes only public.lc_tanks. Reads storage, never changes or deletes a drawing.
-- Safe to run again at any time.
begin;

insert into public.lc_tanks (id, protected)
select distinct lower(split_part(name, '/', 1))::uuid, true
from storage.objects
where bucket_id = 'tanks'
  and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
on conflict (id) do update set protected = true
where lc_tanks.owner is null;

commit;

select count(*) filter (where protected) as protected_aquariums, count(*) as all_aquariums
from public.lc_tanks;
