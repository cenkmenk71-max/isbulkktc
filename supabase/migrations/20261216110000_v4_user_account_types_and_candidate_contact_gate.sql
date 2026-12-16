begin;

create type public.account_type as enum ('candidate', 'employer');
create type public.account_type_status as enum ('active', 'suspended');

-- Account type records are workspace participation, not global platform roles
-- and never grant access to a company by themselves.
create table public.user_account_types (
  user_id uuid not null references auth.users(id) on delete cascade,
  account_type public.account_type not null,
  status public.account_type_status not null default 'active',
  source text not null default 'self'
    check (source in (
      'signup',
      'oauth_signup',
      'self',
      'legacy_candidate_profile',
      'legacy_company_membership',
      'legacy_account_audience',
      'admin'
    )),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, account_type)
);

create index if not exists user_account_types_created_by_idx
  on public.user_account_types (created_by);
create index if not exists user_account_types_updated_by_idx
  on public.user_account_types (updated_by);

create index user_account_types_active_type_idx
  on public.user_account_types (account_type, status, user_id);

alter table public.user_account_types enable row level security;
revoke all on table public.user_account_types from public, anon, authenticated;
grant select on table public.user_account_types to authenticated;

create policy user_account_types_read_own
  on public.user_account_types
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create trigger user_account_types_set_updated_at
  before update on public.user_account_types
  for each row execute function public.set_updated_at();

-- Preserve only evidence-backed legacy classifications. A missing profile or
-- company-membership signal is deliberately left unclassified.
insert into public.user_account_types (
  user_id, account_type, status, source
)
select
  candidate.user_id,
  'candidate'::public.account_type,
  case when profile.status = 'active'
       then 'active'::public.account_type_status
       else 'suspended'::public.account_type_status
  end,
  'legacy_candidate_profile'
from public.candidate_profiles as candidate
join public.profiles as profile on profile.id = candidate.user_id
on conflict (user_id, account_type) do nothing;

insert into public.user_account_types (
  user_id, account_type, status, source
)
select distinct
  member.user_id,
  'employer'::public.account_type,
  case when profile.status = 'active'
       then 'active'::public.account_type_status
       else 'suspended'::public.account_type_status
  end,
  'legacy_company_membership'
from public.company_members as member
join public.profiles as profile on profile.id = member.user_id
where member.status = 'active'
on conflict (user_id, account_type) do nothing;

-- The previous server-authoritative account_audience column is also durable
-- evidence of a user's selected workspace. Preserve it for users who have
-- signed up or switched context but have not yet created a candidate profile
-- or company membership. This does not grant access to either resource:
-- candidate contact access still needs its candidate marker, and employer
-- data remains scoped by company_members.
insert into public.user_account_types (
  user_id, account_type, status, source
)
select
  profile.id,
  profile.account_audience::public.account_type,
  case when profile.status = 'active'
       then 'active'::public.account_type_status
       else 'suspended'::public.account_type_status
  end,
  'legacy_account_audience'
from public.profiles as profile
where profile.account_audience in ('candidate', 'employer')
on conflict (user_id, account_type) do nothing;

-- Email registration stores its selected workspace in auth user metadata.
-- OAuth registration is completed in the callback through the authenticated
-- activation RPC because the provider redirect cannot set trusted metadata.
create or replace function public.handle_auth_user_account_type_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_account_type public.account_type;
begin
  if coalesce(new.raw_user_meta_data ->> 'account_type', '') in ('candidate', 'employer') then
    v_account_type := (new.raw_user_meta_data ->> 'account_type')::public.account_type;

    insert into public.user_account_types (
      user_id, account_type, status, source, created_by, updated_by
    )
    values (
      new.id,
      v_account_type,
      'active'::public.account_type_status,
      'signup',
      new.id,
      new.id
    )
    on conflict (user_id, account_type) do nothing;
  end if;

  return new;
end;
$function$;

revoke all on function public.handle_auth_user_account_type_signup()
  from public, anon, authenticated, service_role;

create trigger on_auth_user_created_account_type
  after insert on auth.users
  for each row execute function public.handle_auth_user_account_type_signup();

-- Legacy/service-created candidate profiles and company memberships also
-- produce evidence of workspace participation. A suspended account type is
-- never silently reactivated by a subsequent profile or membership event.
create or replace function public.sync_candidate_account_type_from_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (
    select 1 from public.profiles as profile
    where profile.id = new.user_id and profile.status = 'active'
  ) then
    insert into public.user_account_types (
      user_id, account_type, status, source
    )
    values (
      new.user_id,
      'candidate'::public.account_type,
      'active'::public.account_type_status,
      'self'
    )
    on conflict (user_id, account_type) do nothing;
  end if;

  return new;
end;
$function$;

revoke all on function public.sync_candidate_account_type_from_profile()
  from public, anon, authenticated, service_role;

create trigger candidate_profiles_sync_account_type
  after insert on public.candidate_profiles
  for each row execute function public.sync_candidate_account_type_from_profile();

create or replace function public.sync_employer_account_type_from_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'active'
     and exists (
       select 1 from public.profiles as profile
       where profile.id = new.user_id and profile.status = 'active'
     ) then
    insert into public.user_account_types (
      user_id, account_type, status, source
    )
    values (
      new.user_id,
      'employer'::public.account_type,
      'active'::public.account_type_status,
      'self'
    )
    on conflict (user_id, account_type) do nothing;
  end if;

  return new;
end;
$function$;

revoke all on function public.sync_employer_account_type_from_membership()
  from public, anon, authenticated, service_role;

create trigger company_members_sync_account_type
  after insert or update of status on public.company_members
  for each row execute function public.sync_employer_account_type_from_membership();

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

  select profile.status
    into v_profile_status
  from public.profiles as profile
  where profile.id = v_actor;

  if not found or v_profile_status <> 'active' then
    raise exception 'An active account is required.'
      using errcode = '42501';
  end if;

  select account_type_row.status
    into v_existing_status
  from public.user_account_types as account_type_row
  where account_type_row.user_id = v_actor
    and account_type_row.account_type = _account_type
  for update;

  if v_existing_status = 'suspended' then
    raise exception 'This workspace has been suspended by an administrator.'
      using errcode = '42501';
  end if;

  insert into public.user_account_types (
    user_id, account_type, status, source, created_by, updated_by
  )
  values (
    v_actor,
    _account_type,
    'active'::public.account_type_status,
    'self',
    v_actor,
    v_actor
  )
  on conflict (user_id, account_type) do nothing;

  update public.profiles
  set account_audience = _account_type::text
  where id = v_actor;

  if _account_type = 'candidate'::public.account_type then
    insert into public.candidate_profiles (user_id)
    values (v_actor)
    on conflict (user_id) do nothing;
  end if;
end;
$function$;

revoke all on function public.activate_user_account_type(public.account_type)
  from public, anon, authenticated, service_role;
grant execute on function public.activate_user_account_type(public.account_type)
  to authenticated;

-- Used only inside trusted server RPCs and authenticated RLS policies.
create or replace function public.has_active_candidate_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles as profile
    join public.user_account_types as account_type_row
      on account_type_row.user_id = profile.id
    where profile.id = (select auth.uid())
      and profile.status = 'active'
      and account_type_row.account_type = 'candidate'::public.account_type
      and account_type_row.status = 'active'::public.account_type_status
  );
$function$;
create or replace function public.has_active_employer_account()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles as profile
    join public.user_account_types as account_type_row
      on account_type_row.user_id = profile.id
    where profile.id = (select auth.uid())
      and profile.status = 'active'
      and account_type_row.account_type = 'employer'::public.account_type
      and account_type_row.status = 'active'::public.account_type_status
  );
$function$;

revoke all on function public.has_active_employer_account()
  from public, anon, authenticated, service_role;

create or replace function public.has_selected_candidate_workspace()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.has_active_candidate_account()
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.status = 'active'
        and profile.account_audience = 'candidate'
    );
$function$;

revoke all on function public.has_selected_candidate_workspace()
  from public, anon, authenticated, service_role;
grant execute on function public.has_selected_candidate_workspace() to authenticated;

create or replace function public.has_selected_employer_workspace()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.has_active_employer_account()
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.status = 'active'
        and profile.account_audience = 'employer'
    );
$function$;

revoke all on function public.has_selected_employer_workspace()
  from public, anon, authenticated, service_role;
grant execute on function public.has_selected_employer_workspace() to authenticated;

create or replace function public.can_view_employer_contacts()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.has_selected_candidate_workspace()
    and exists (
      select 1 from public.candidate_profiles as candidate_profile
      where candidate_profile.user_id = (select auth.uid())
    );
$function$;

revoke all on function public.can_view_employer_contacts() from public, anon;
grant execute on function public.can_view_employer_contacts() to authenticated;

create or replace function public.is_active_company_member(
  _company_id uuid,
  _allowed_roles public.company_role[] default null
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.has_selected_employer_workspace()
    and exists (
      select 1
      from public.company_members as member_row
      where member_row.company_id = _company_id
        and member_row.user_id = (select auth.uid())
        and member_row.status = 'active'
        and (
          _allowed_roles is null
          or member_row.membership_role = any (_allowed_roles)
        )
    );
$function$;

revoke all on function public.is_active_company_member(uuid, public.company_role[])
  from public, anon;
grant execute on function public.is_active_company_member(uuid, public.company_role[])
  to authenticated;


revoke all on function public.has_active_candidate_account()
  from public, anon, authenticated, service_role;
-- Internal helper; clients use the selected-workspace predicates below.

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
  v_profile_status text;
  v_search text := pg_catalog.left(pg_catalog.btrim(coalesce(_search, '')), 100);
  v_filter text := coalesce(_filter, 'all');
  v_limit integer := greatest(1, least(coalesce(_limit, 50), 100));
  v_offset integer := greatest(0, least(coalesce(_offset, 0), 1000000));
  v_result jsonb;
begin
  select profile.status
    into v_profile_status
  from public.profiles as profile
  where profile.id = v_actor;

  if v_actor is null
     or v_profile_status <> 'active'
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if v_filter not in ('all', 'candidate', 'employer', 'both', 'unclassified', 'suspended') then
    raise exception 'Invalid account-type filter.' using errcode = '22023';
  end if;

  with account_rows as (
    select
      profile.id as user_id,
      auth_user.email,
      profile.display_name,
      profile.status as profile_status,
      profile.created_at,
      auth_user.email_confirmed_at,
      coalesce(
        (
          select pg_catalog.array_agg(account_type_row.account_type::text order by account_type_row.account_type::text)
          from public.user_account_types as account_type_row
          where account_type_row.user_id = profile.id
            and account_type_row.status = 'active'::public.account_type_status
        ),
        array[]::text[]
      ) as account_types,
      coalesce(
        (
          select pg_catalog.array_agg(account_type_row.account_type::text order by account_type_row.account_type::text)
          from public.user_account_types as account_type_row
          where account_type_row.user_id = profile.id
            and account_type_row.status = 'suspended'::public.account_type_status
        ),
        array[]::text[]
      ) as suspended_types,
      coalesce(company_summary.company_count, 0)::integer as company_count,
      coalesce(company_summary.company_names, array[]::text[]) as company_names
    from public.profiles as profile
    join auth.users as auth_user on auth_user.id = profile.id
    left join lateral (
      select
        pg_catalog.count(distinct member.company_id)::integer as company_count,
        pg_catalog.array_agg(distinct company.name order by company.name)
          filter (where company.name is not null) as company_names
      from public.company_members as member
      join public.companies as company on company.id = member.company_id
      where member.user_id = profile.id
        and member.status = 'active'
    ) as company_summary on true
  ),
  filtered as (
    select account_row.*
    from account_rows as account_row
    where (
      v_search = ''
      or account_row.email ilike '%' || v_search || '%'
      or account_row.display_name ilike '%' || v_search || '%'
    )
    and (
      v_filter = 'all'
      or (v_filter = 'candidate'
          and 'candidate' = any(account_row.account_types)
          and not ('employer' = any(account_row.account_types)))
      or (v_filter = 'employer'
          and 'employer' = any(account_row.account_types)
          and not ('candidate' = any(account_row.account_types)))
      or (v_filter = 'both'
          and 'candidate' = any(account_row.account_types)
          and 'employer' = any(account_row.account_types))
      or (v_filter = 'unclassified'
          and cardinality(account_row.account_types) = 0
          and cardinality(account_row.suspended_types) = 0)
      or (v_filter = 'suspended'
          and cardinality(account_row.suspended_types) > 0)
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
            'userId', page.user_id,
            'email', page.email,
            'displayName', page.display_name,
            'profileStatus', page.profile_status,
            'accountTypes', page.account_types,
            'suspendedTypes', page.suspended_types,
            'companyCount', page.company_count,
            'companies', page.company_names,
            'createdAt', page.created_at,
            'emailConfirmed', page.email_confirmed_at is not null
          )
          order by page.created_at desc, page.user_id
        )
        from paged as page
      ),
      '[]'::jsonb
    )
  )
  into v_result;

  return v_result;
end;
$function$;

revoke all on function public.admin_list_user_account_types(text, text, integer, integer)
  from public, anon, authenticated, service_role;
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
  v_profile_status text;
  v_existing boolean;
begin
  select profile.status
    into v_profile_status
  from public.profiles as profile
  where profile.id = v_actor;

  if v_actor is null
     or v_profile_status <> 'active'
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _user_id is null or _account_type is null or _enabled is null then
    raise exception 'A user, account type and explicit action are required.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.profiles as target
    where target.id = _user_id and target.status = 'active'
  ) then
    raise exception 'The target account is missing or inactive.'
      using errcode = '42501';
  end if;

  select exists (
    select 1 from public.user_account_types as target_type
    where target_type.user_id = _user_id
      and target_type.account_type = _account_type
  ) into v_existing;

  if _enabled then
    insert into public.user_account_types (
      user_id, account_type, status, source, created_by, updated_by
    )
    values (
      _user_id, _account_type, 'active'::public.account_type_status,
      'admin', v_actor, v_actor
    )
    on conflict (user_id, account_type) do update
      set status = 'active'::public.account_type_status,
          source = 'admin',
          updated_by = v_actor,
          updated_at = pg_catalog.now();

    if _account_type = 'candidate'::public.account_type then
      insert into public.candidate_profiles (user_id)
      values (_user_id)
      on conflict (user_id) do nothing;
    end if;
  else
    if not v_existing then
      raise exception 'The requested workspace is not assigned.'
        using errcode = 'P0002';
    end if;

    update public.user_account_types
    set status = 'suspended'::public.account_type_status,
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
    case when _enabled
      then 'account_type.activated_by_admin'
      else 'account_type.suspended_by_admin'
    end,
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
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_user_account_type(uuid, public.account_type, boolean)
  to authenticated;

-- The detail RPC uses the same candidate workspace check as the RLS policies.
create or replace function public.get_public_job_details(_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_can_view_employer_contacts boolean := false;
  v_result jsonb;
begin
  v_can_view_employer_contacts := public.can_view_employer_contacts();
  if _slug is null
    or pg_catalog.char_length(_slug) not between 2 and 100
    or _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid public job slug.';
  end if;

  select pg_catalog.jsonb_build_object(
    'id', j.id,
    'company_id', j.company_id,
    'title', j.title,
    'slug', j.slug,
    'summary',
      case
        when v_can_view_employer_contacts then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_can_view_employer_contacts then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_can_view_employer_contacts then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_can_view_employer_contacts then j.responsibilities
        else public.redact_unregistered_job_contacts(j.responsibilities)
      end,
    'job_type', j.job_type,
    'workplace_mode', j.workplace_mode,
    'district', j.district,
    'published_at', j.published_at,
    'expires_at', j.expires_at,
    'modified_at',
      case
        when j.publication_source = 'platform' then j.updated_at
        else coalesce(
          source_import.source_updated_at,
          source_import.source_published_at,
          j.published_at
        )
      end,
    'publication_source', j.publication_source,
    'source_site', source_import.source,
    'source_listing_url',
      case
        when source_import.source = 'iskibris'
          and source_import.source_job_id ~ '^[0-9]{1,18}$'
          then 'https://www.iskibris.com/jobs/' || source_import.source_job_id
        when source_import.source = 'isbulkibris'
          and source_import.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then 'https://isbulkibris.com/jobs/' || source_import.source_job_id
        else null
      end,
    'company', pg_catalog.jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'slug', c.slug,
      'phone',
        case when v_can_view_employer_contacts then c.phone else null end,
      'public_email',
        case when v_can_view_employer_contacts then c.public_email else null end,
      'address',
        case when v_can_view_employer_contacts then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_can_view_employer_contacts then c.profile_description
            else public.redact_unregistered_job_contacts(c.profile_description)
          end,
          ''
        ),
      'categories', c.categories,
      'website', c.website,
      'municipality', c.municipality,
      'source_profile_url',
        case
          when j.publication_source = 'source_site' then c.source_profile_url
          else null
        end,
      'logo_url',
        case
          when j.publication_source = 'source_site' then c.logo_url
          else null
        end
    )
  )
  into v_result
  from public.jobs as j
  join public.companies as c on c.id = j.company_id
  left join public.job_source_imports as source_import
    on source_import.job_id = j.id
  where j.slug = _slug
    and j.status = 'published'
    and j.published_at <= pg_catalog.now()
    and j.expires_at > pg_catalog.now()
    and (
      (
        j.publication_source = 'platform'
        and c.verification_status = 'verified'
      )
      or (
        j.publication_source = 'source_site'
        and public.is_public_source_job(j.id)
      )
    );

  return v_result;
end;
$$;

revoke all on function public.get_public_job_details(text)
  from public, anon, authenticated;
grant execute on function public.get_public_job_details(text)
  to anon, authenticated;

-- A company workspace type is required to create the first company, while all
-- subsequent company reads and writes remain scoped by company_members roles.
create or replace function public.create_company(company_name text, company_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text := pg_catalog.btrim(company_name);
  v_slug text := pg_catalog.lower(pg_catalog.btrim(company_slug));
  v_company_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles as actor_profile
    where actor_profile.id = v_user_id
      and actor_profile.status = 'active'
  ) then
    raise exception 'An active account is required.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles as selected_profile
    where selected_profile.id = v_user_id
      and selected_profile.status = 'active'
      and selected_profile.account_audience = 'employer'
      and public.has_selected_employer_workspace()
  ) then
    raise exception 'An active employer workspace is required to create a company.'
      using errcode = '42501';
  end if;

  if v_name is null
     or pg_catalog.char_length(v_name) < 2
     or pg_catalog.char_length(v_name) > 120 then
    raise exception 'Company name must be between 2 and 120 characters.'
      using errcode = '22023';
  end if;

  if v_slug is null
     or pg_catalog.char_length(v_slug) < 2
     or pg_catalog.char_length(v_slug) > 80
     or v_slug ~ '[^a-z0-9-]'
     or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Company slug has an invalid format.'
      using errcode = '22023';
  end if;

  insert into public.companies (name, slug)
  values (v_name, v_slug)
  returning id into v_company_id;

  insert into public.company_members (company_id, user_id, membership_role)
  values (v_company_id, v_user_id, 'owner');

  insert into public.audit_logs (
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata_redacted
  )
  values (
    v_user_id,
    'company.created',
    'company',
    v_company_id,
    pg_catalog.jsonb_build_object('verification_status', 'pending')
  );

  return v_company_id;
end;
$$;

revoke all on function public.create_company(text, text)
  from public, anon, authenticated;
grant execute on function public.create_company(text, text)
  to authenticated;

create or replace function public.create_resume(
  _candidate_id uuid,
  _storage_path text,
  _original_filename text,
  _file_size_bytes bigint,
  _mime_type text,
  _page_count integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_id uuid;
  actor_id uuid := auth.uid();
begin
  if auth.role() <> 'authenticated'
     or actor_id is null
     or _candidate_id <> actor_id
     or not exists (
       select 1 from public.profiles as profile_row
       where profile_row.id = actor_id and profile_row.status = 'active'
     )
     or not public.can_view_employer_contacts()
     or left(_storage_path, char_length(actor_id::text) + 1) <> actor_id::text || '/'
  then
    raise exception 'An active candidate may only register their own resume.'
      using errcode = '42501';
  end if;

  insert into public.resumes (
    candidate_id, storage_path, original_filename, file_size_bytes, mime_type, page_count
  )
  values (
    actor_id, _storage_path, _original_filename, _file_size_bytes, _mime_type, _page_count
  )
  returning id into created_id;

  return created_id;
end;
$$;

create or replace function public.update_resume_title(
  _resume_id uuid,
  _title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
begin
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_id;

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if not public.can_view_employer_contacts() then
    raise exception 'An active candidate workspace is required.' using errcode = '42501';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  if char_length(_title) < 1 or char_length(_title) > 255 then
    raise exception 'Title must be between 1 and 255 characters.' using errcode = '22023';
  end if;

  update public.resumes
  set title = _title, updated_at = now()
  where id = _resume_id
    and candidate_id = auth.uid();

  if not found then
    raise exception 'Resume not found or you do not own this resume.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.delete_candidate_resume(
  _resume_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
begin
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_id;

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if not public.can_view_employer_contacts() then
    raise exception 'An active candidate workspace is required.' using errcode = '42501';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  delete from public.resumes where id = _resume_id;
end;
$$;

create or replace function public.reorder_candidate_resumes(
  _resume_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  i integer;
begin
  -- Verify all resumes belong to the caller
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_ids[1];

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if not public.can_view_employer_contacts() then
    raise exception 'An active candidate workspace is required.' using errcode = '42501';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  for i in 1..array_length(_resume_ids, 1) loop
    update public.resumes
    set display_order = i, updated_at = now()
    where id = _resume_ids[i] and candidate_id = v_candidate_id;
  end loop;
end;
$$;

create or replace function public.apply_to_job(
	_job_id uuid,
	_cover_letter text,
	_share_contact_email boolean,
	_resume_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_actor uuid := (select auth.uid());
	v_application_id uuid;
	v_event_id uuid;
	v_company_id uuid;
	v_email text;
	v_member record;
	v_resume_candidate_id uuid;
	v_resume_status text;
begin
	if v_actor is null
		 or not exists (
			 select 1 from public.profiles as p
			 where p.id = v_actor and p.status = 'active'
		 )
		 or not exists (
			 select 1 from public.candidate_profiles as cp
			 where cp.user_id = v_actor
		 )
			 or not public.can_view_employer_contacts() then
		raise exception 'An active candidate profile is required.'
			using errcode = '42501';
	end if;

	if _cover_letter is null
		 or pg_catalog.char_length(_cover_letter) > 5000
		 or _share_contact_email is null then
		raise exception 'The application details are invalid.'
			using errcode = '22023';
	end if;

	if _resume_id is not null then
		select r.candidate_id, r.status
			into v_resume_candidate_id, v_resume_status
		from public.resumes as r
		where r.id = _resume_id;

		if not found then
			raise exception 'The requested resume does not exist.'
				using errcode = '22023';
		end if;

		if v_resume_candidate_id is distinct from v_actor then
			raise exception 'The resume does not belong to this candidate.'
				using errcode = '22023';
		end if;

		if v_resume_status not in ('uploaded', 'parsed') then
			raise exception 'The resume is not available for applications.'
				using errcode = '22023';
		end if;
	end if;

	select j.company_id into v_company_id
	from public.jobs as j
	join public.companies as c on c.id = j.company_id
	where j.id = _job_id
		and j.status = 'published'
		and j.published_at <= pg_catalog.now()
		and j.expires_at > pg_catalog.now()
		and c.verification_status = 'verified'
		and j.publication_source = 'platform';

	if v_company_id is null then
		raise exception 'The job is not open for applications.'
			using errcode = '22023';
	end if;

	insert into public.applications (job_id, candidate_id, cover_letter, resume_id)
	values (_job_id, v_actor, pg_catalog.btrim(_cover_letter), _resume_id)
	returning id into v_application_id;

	if _share_contact_email then
		select u.email into v_email
		from auth.users as u
		where u.id = v_actor and u.email_confirmed_at is not null;

		if v_email is null then
			raise exception 'A verified email address is required to share contact details.'
				using errcode = '22023';
		end if;

		insert into public.application_contact_shares (
			application_id, candidate_id, email
		) values (v_application_id, v_actor, v_email);
	end if;

	insert into public.application_events (
		application_id, event_type, actor_id, to_status
	) values (
		v_application_id, 'submitted', v_actor, 'submitted'
	)
	returning id into v_event_id;

	perform public.enqueue_application_notification(v_actor, v_event_id);

	for v_member in
		select cm.user_id
		from public.company_members as cm
		where cm.company_id = v_company_id
			and cm.status = 'active'
			and cm.membership_role in ('owner', 'recruiter')
	loop
		perform public.enqueue_application_notification(v_member.user_id, v_event_id);
	end loop;

	insert into public.audit_logs (
		actor_id, action, resource_type, resource_id, metadata_redacted
	) values (
		v_actor, 'application.submitted', 'application', v_application_id,
		pg_catalog.jsonb_build_object('job_id', _job_id)
	);

	return v_application_id;
end;
$$;


-- Candidate-owned records are available only in the selected, active candidate
-- workspace. Platform-admin read access remains separate.
drop policy if exists candidate_profiles_read_owner_or_admin
  on public.candidate_profiles;
create policy candidate_profiles_read_owner_or_admin
  on public.candidate_profiles for select to authenticated
  using (
    ((select auth.uid()) = user_id and public.has_selected_candidate_workspace())
    or public.has_platform_role('platform_admin')
  );

drop policy if exists candidate_profiles_insert_own
  on public.candidate_profiles;
create policy candidate_profiles_insert_own
  on public.candidate_profiles for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.has_selected_candidate_workspace()
  );

drop policy if exists candidate_profiles_update_own
  on public.candidate_profiles;
create policy candidate_profiles_update_own
  on public.candidate_profiles for update to authenticated
  using (
    (select auth.uid()) = user_id
    and public.has_selected_candidate_workspace()
  )
  with check (
    (select auth.uid()) = user_id
    and public.has_selected_candidate_workspace()
  );

drop policy if exists resumes_owner_read on public.resumes;
create policy resumes_owner_read
  on public.resumes for select to authenticated
  using (
    candidate_id = (select auth.uid())
    and public.can_view_employer_contacts()
  );

drop policy if exists resume_versions_owner_read on public.resume_versions;
create policy resume_versions_owner_read
  on public.resume_versions for select to authenticated
  using (
    public.can_view_employer_contacts()
    and exists (
      select 1
      from public.resumes as resume_row
      where resume_row.id = resume_versions.resume_id
        and resume_row.candidate_id = (select auth.uid())
    )
  );

drop policy if exists saved_jobs_owner_select on public.saved_jobs;
create policy saved_jobs_owner_select
  on public.saved_jobs for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.has_selected_candidate_workspace()
  );

drop policy if exists saved_jobs_owner_insert on public.saved_jobs;
create policy saved_jobs_owner_insert
  on public.saved_jobs for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.has_selected_candidate_workspace()
    and exists (
      select 1 from public.jobs as job_row
      where job_row.id = saved_jobs.job_id
        and job_row.status = 'published'
        and job_row.expires_at > pg_catalog.now()
    )
  );

drop policy if exists saved_jobs_owner_delete on public.saved_jobs;
create policy saved_jobs_owner_delete
  on public.saved_jobs for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.has_selected_candidate_workspace()
  );

-- Replace the legacy permissive policy. Leaving it in place would OR-combine
-- its broad active-profile/company-member branches with the workspace-specific
-- policies below and make the selected-workspace boundary ineffective.
drop policy if exists applications_read_consolidated on public.applications;

drop policy if exists applications_candidate_read_own on public.applications;
create policy applications_candidate_read_own
  on public.applications for select to authenticated
  using (
    candidate_id = (select auth.uid())
    and public.can_view_employer_contacts()
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid()) and profile.status = 'active'
    )
  );

drop policy if exists applications_company_read_job_applicants on public.applications;
create policy applications_company_read_job_applicants
  on public.applications for select to authenticated
  using (
    exists (
      select 1
      from public.jobs as job_row
      where job_row.id = applications.job_id
        and public.is_active_company_member(
          job_row.company_id,
          array['owner', 'recruiter']::public.company_role[]
        )
    )
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid()) and profile.status = 'active'
    )
  );

-- Platform administrators have a separate AAL2-gated read path. The helper
-- checks both the active platform role and the current JWT assurance level.
drop policy if exists applications_platform_admin_read on public.applications;
create policy applications_platform_admin_read
  on public.applications for select to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role));

-- Existing member/admin company policies remain in force; this removes only
-- the older broad member-or-admin policy that bypasses selected-workspace checks.
drop policy if exists companies_read_member_or_admin on public.companies;
drop policy if exists companies_read_verified_active on public.companies;
create policy companies_read_verified_candidate
  on public.companies for select to authenticated
  using (
    verification_status = 'verified'
    and public.can_view_employer_contacts()
  );

drop policy if exists company_directory_overrides_read_active
  on public.company_directory_overrides;
create policy company_directory_overrides_read_candidate
  on public.company_directory_overrides for select to authenticated
  using (public.can_view_employer_contacts());


commit;