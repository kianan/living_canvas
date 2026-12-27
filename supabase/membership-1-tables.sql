begin;

create table if not exists public.lc_config (
  key text primary key,
  value text not null
);
alter table public.lc_config enable row level security;

create table if not exists public.lc_plans (
  id text primary key check (id in ('guest', 'member', 'premium')),
  max_animals int not null check (max_animals between 1 and 40),
  max_types int not null check (max_types between 1 and 100),
  can_choose boolean not null
);
alter table public.lc_plans enable row level security;

create table if not exists public.lc_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'member' references public.lc_plans(id),
  created_at timestamptz not null default now()
);
alter table public.lc_members enable row level security;

create table if not exists public.lc_tanks (
  id uuid primary key,
  owner uuid references public.lc_members(user_id) on delete set null,
  key_hash text,
  animals int check (animals between 1 and 40),
  protected boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
alter table public.lc_tanks enable row level security;

insert into public.lc_config (key, value) values ('limits_on', 'false')
on conflict (key) do nothing;

insert into public.lc_plans (id, max_animals, max_types, can_choose) values
  ('guest', 5, 10, false),
  ('member', 10, 15, false),
  ('premium', 40, 25, true)
on conflict (id) do nothing;

-- Row Level Security alone already keeps the public keys out. This is the second lock.
revoke all on public.lc_config, public.lc_plans, public.lc_members, public.lc_tanks from anon, authenticated;
grant select, insert, update, delete on public.lc_config, public.lc_plans, public.lc_members, public.lc_tanks to service_role;

-- Read all inputs in a single snapshot, without reading the registration hash.
create or replace function public.lc_plan_inputs(tank_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'limitsOn', c.value = 'true',
    'tank', jsonb_build_object('owner', t.owner, 'protected', t.protected, 'animals', t.animals),
    'member', case when m.user_id is not null then jsonb_build_object('plan', m.plan) end,
    'plans', (select jsonb_agg(p) from public.lc_plans p)
  )
  from public.lc_tanks t
  join public.lc_config c on c.key = 'limits_on'
  left join public.lc_members m on m.user_id = t.owner
  where t.id = tank_id
$$;
revoke execute on function public.lc_plan_inputs(uuid) from public, anon, authenticated;
grant execute on function public.lc_plan_inputs(uuid) to service_role;

commit;
