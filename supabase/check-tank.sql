-- Look at one aquarium. Replace the example id with the part after "s=" in the link under its QR code.
-- Only reads.
with tank as (select '00000000-0000-4000-8000-000000000001'::uuid as id)
select
  coalesce(t.protected, false) as protected,
  t.id is not null as has_record,
  t.owner is not null as has_owner,
  m.plan as owner_plan,
  (select count(*) from storage.objects o
    where o.bucket_id = 'tanks' and lower(split_part(o.name, '/', 1)) = tank.id::text) as drawings,
  case when t.id is null or t.protected then 40
       when t.owner is null then (select max_animals from public.lc_plans where id = 'guest')
       when p.can_choose then least(coalesce(t.animals, p.max_animals), p.max_animals)
       else p.max_animals end as animals_with_limits_on
from tank
left join public.lc_tanks t on t.id = tank.id
left join public.lc_members m on m.user_id = t.owner
left join public.lc_plans p on p.id = m.plan;
