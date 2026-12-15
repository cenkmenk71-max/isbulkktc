begin;

create type public.account_type as enum ('candidate', 'employer');
create type public.account_type_status as enum ('active', 'suspended');

-- Account types describe which user workspaces a person has explicitly joined.
-- Employer company permissions remain separately governed by company_members.
create table public.user_account_types (
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_type public.account_type not null,
  status public.account_type_status not null default 'active',
  source text not null default 'self'
    check (source in ('self', 'legacy_candidate_profile', 'legacy_company_membership', 'admin')),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, account_type)
);

create index user_account_types_type_status_idx
  on public.user_account_types (account_type, status, user_id);

alter table public.user_account_types enable row level security;
revoke all on table public.user_account_types from anon, authenticated;
grant select on table public.user_account_types to authenticated;

create policy user_account_types_read_own
  on public.user_account_types
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create trigger user_account_types_set_updated_at
  before update on public.user_account_types
  for each row execute function public.set_updated_at();

-- Backfill only facts that can be proven from existing production rows.
-- A candidate_profiles row proves candidate participation; an active company
-- membership proves employer participation. Missing evidence is NOT guessed.
insert into public.user_account_types (
  user_id, account_type, status, source
)
select cp.user_id, 'candidate', 'active', 'legacy_candidate_profile'
from public.candidate_profiles as cp
on conflict (user_id, account_type) do nothing;

insert into public.user_account_types (
  user_id, account_type, status, source
)
select distinct cm.user_id, 'employer', 'active', 'legacy_company_membership'
from public.company_members as cm
where cm.status = 'active'
on conflict (user_id, account_type) do nothing;

create or replace function public.activate_user_account_type(
  _account_type public.account_type
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile_status text;
  v_existing_status public.account_type_status;
begin
  if v_actor is null or _account_type is null then
    raise exception 'Authentication and an account type are required.'
      using errcode = '42501';
  end if;

  select p.status
    into v_profile_status
  from public.profiles as p
  where p.id = v_actor;

  if not found or v_profile_status <> 'active' then
    raise exception 'An active account is required.'
      using errcode = '42501';
  end if;

  select uat.status
    into v_existing_status
  from public.user_account_types as uat
  where uat.user_id = v_actor
    and uat.account_type = _account_type;

  if v_existing_status = 'suspended' then
    raise exception 'This workspace has been suspended.'
      using errcode = '42501';
  end if;

  insert into public.user_account_types (
    user_id, account_type, status, source, created_by, updated_by
  )
  values (
    v_actor, _account_type, 'active', 'self', v_actor, v_actor
  )
  on conflict (user_id, account_type) do nothing;
end;
$function$;

revoke all on function public.activate_user_account_type(public.account_type)
  from public, anon, authenticated;
grant execute on function public.activate_user_account_type(public.account_type)
  to authenticated;

create or replace function public.admin_list_user_account_types(
  _search text default null,
  _filter text default 'all',
  _limit integer default 50,
  _offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_search text := pg_catalog.left(pg_catalog.btrim(coalesce(_search, '')), 100);
  v_filter text := coalesce(_filter, 'all');
  v_limit integer := greatest(1, least(coalesce(_limit, 50), 100));
  v_offset integer := greatest(0, least(coalesce(_offset, 0), 1000000));
  v_result jsonb;
begin
  if v_actor is null
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if v_filter not in ('all', 'candidate', 'employer', 'both', 'unclassified', 'suspended') then
    raise exception 'Invalid account-type filter.' using errcode = '22023';
  end if;

  with account_rows as (
    select
      p.id as user_id,
      au.email,
      p.display_name,
      p.status as profile_status,
      p.created_at,
      au.email_confirmed_at,
      coalesce(
        pg_catalog.array_agg(distinct uat.account_type::text)
          filter (where uat.status = 'active'),
        array[]::text[]
      ) as account_types,
      coalesce(
        pg_catalog.array_agg(distinct uat.account_type::text)
          filter (where uat.status = 'suspended'),
        array[]::text[]
      ) as suspended_types,
      pg_catalog.count(distinct cm.company_id)
        filter (where cm.status = 'active')::integer as company_count,
      coalesce(
        pg_catalog.array_agg(distinct c.name)
          filter (where cm.status = 'active' and c.name is not null),
        array[]::text[]
      ) as company_names
    from public.profiles as p
    join auth.users as au on au.id = p.id
    left join public.user_account_types as uat on uat.user_id = p.id
    left join public.company_members as cm on cm.user_id = p.id
    left join public.companies as c on c.id = cm.company_id
    group by p.id, au.email, p.display_name, p.status, p.created_at, au.email_confirmed_at
  ),
  filtered as (
    select ar.*
    from account_rows as ar
    where (
      v_search = ''
      or ar.email ilike '%' || v_search || '%'
      or ar.display_name ilike '%' || v_search || '%'
    )
    and (
      v_filter = 'all'
      or (v_filter = 'candidate' and 'candidate' = any(ar.account_types)
          and not ('employer' = any(ar.account_types)))
      or (v_filter = 'employer' and 'employer' = any(ar.account_types)
          and not ('candidate' = any(ar.account_types)))
      or (v_filter = 'both' and 'candidate' = any(ar.account_types)
          and 'employer' = any(ar.account_types))
      or (v_filter = 'unclassified' and cardinality(ar.account_types) = 0)
      or (v_filter = 'suspended' and cardinality(ar.suspended_types) > 0)
    )
  ),
  paged as (
    select *
    from filtered
    order by created_at desc, user_id
    limit v_limit offset v_offset
  )
  select pg_catalog.jsonb_build_object(
    'totalCount', (select pg_catalog.count(*) from filtered),
    'items', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'userId', pg.user_id,
            'email', pg.email,
            'displayName', pg.display_name,
            'profileStatus', pg.profile_status,
            'accountTypes', pg.account_types,
            'suspendedTypes', pg.suspended_types,
            'companyCount', pg.company_count,
            'companies', pg.company_names,
            'createdAt', pg.created_at,
            'emailConfirmed', pg.email_confirmed_at is not null
          )
          order by pg.created_at desc, pg.user_id
        )
        from paged as pg
      ),
      '[]'::jsonb
    )
  )
  into v_result;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_user_account_types(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.admin_list_user_account_types(text, text, integer, integer)
  to authenticated;

create or replace function public.admin_set_user_account_type(
  _user_id uuid,
  _account_type public.account_type,
  _enabled boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _user_id is null or _account_type is null or _enabled is null then
    raise exception 'A user, account type and explicit action are required.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.profiles as p
    where p.id = _user_id and p.status = 'active'
  ) then
    raise exception 'The target account is missing or inactive.'
      using errcode = '42501';
  end if;

  if _enabled then
    insert into public.user_account_types (
      user_id, account_type, status, source, created_by, updated_by
    )
    values (
      _user_id, _account_type, 'active', 'admin', v_actor, v_actor
    )
    on conflict (user_id, account_type) do update
      set status = 'active',
          source = 'admin',
          updated_by = v_actor,
          updated_at = pg_catalog.now();
  else
    update public.user_account_types
    set status = 'suspended',
        source = 'admin',
        updated_by = v_actor,
        updated_at = pg_catalog.now()
    where user_id = _user_id
      and account_type = _account_type;
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    v_actor,
    case when _enabled then 'account_type.activated_by_admin' else 'account_type.suspended_by_admin' end,
    'user_account_type',
    _user_id,
    pg_catalog.jsonb_build_object(
      'account_type', _account_type::text,
      'enabled', _enabled
    )
  );
end;
$function$;

revoke all on function public.admin_set_user_account_type(uuid, public.account_type, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_set_user_account_type(uuid, public.account_type, boolean)
  to authenticated;

commit;
