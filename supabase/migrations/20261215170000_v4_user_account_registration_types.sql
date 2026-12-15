begin;
create type public.account_type as enum ('candidate', 'employer');

create table public.user_account_types (
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_type public.account_type not null,
  source text not null check (source in (
    'password_signup','oauth_signup','workspace_activation',
    'candidate_profile_created','company_owner_membership',
    'backfill_auth_metadata','backfill_candidate_profile','backfill_company_owner'
  )),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, account_type)
);
comment on table public.user_account_types is
  'Registration/workspace intent for admin reporting and workspace switching only. It is not an authorization role; company access remains governed by active company_members rows and company-scoped permissions.';

alter table public.user_account_types enable row level security;
alter table public.user_account_types force row level security;
revoke all on table public.user_account_types from public, anon, authenticated;
grant select on table public.user_account_types to authenticated;
grant all on table public.user_account_types to service_role;
create policy user_account_types_read_own on public.user_account_types
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.record_user_account_type(
  _user_id uuid, _account_type public.account_type, _source text
)
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if _user_id is null or _account_type is null or _source is null
     or _source not in (
       'password_signup','oauth_signup','workspace_activation',
       'candidate_profile_created','company_owner_membership',
       'backfill_auth_metadata','backfill_candidate_profile','backfill_company_owner'
     ) then
    raise exception 'The account type evidence is invalid.' using errcode = '22023';
  end if;
  insert into public.user_account_types(user_id,account_type,source)
  select _user_id,_account_type,_source
  where exists (select 1 from public.profiles p where p.id=_user_id and p.status='active')
  on conflict(user_id,account_type) do nothing;
end;
$function$;
revoke all on function public.record_user_account_type(uuid,public.account_type,text)
  from public,anon,authenticated,service_role;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_display_name text;
  v_registration_audience text;
begin
  v_display_name := pg_catalog.left(pg_catalog.btrim(coalesce(
    new.raw_user_meta_data ->> 'display_name',
    pg_catalog.split_part(coalesce(new.email,''),'@',1),
    'Aday'
  )),80);
  insert into public.profiles(id,display_name)
  values(new.id,case when pg_catalog.char_length(v_display_name)>=2 then v_display_name else 'Aday' end)
  on conflict(id) do nothing;

  v_registration_audience := new.raw_user_meta_data ->> 'registration_audience';
  if v_registration_audience='candidate' then
    perform public.record_user_account_type(new.id,'candidate'::public.account_type,'password_signup');
  elsif v_registration_audience='employer' then
    perform public.record_user_account_type(new.id,'employer'::public.account_type,'password_signup');
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_auth_user() from public,anon,authenticated;

create or replace function public.record_candidate_profile_account_type()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform public.record_user_account_type(new.user_id,'candidate'::public.account_type,'candidate_profile_created');
  return new;
end;
$function$;
revoke all on function public.record_candidate_profile_account_type() from public,anon,authenticated;
create trigger candidate_profiles_record_account_type
  after insert on public.candidate_profiles
  for each row execute function public.record_candidate_profile_account_type();

create or replace function public.record_company_owner_account_type()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.membership_role='owner' then
    perform public.record_user_account_type(new.user_id,'employer'::public.account_type,'company_owner_membership');
  end if;
  return new;
end;
$function$;
revoke all on function public.record_company_owner_account_type() from public,anon,authenticated;
create trigger company_members_record_owner_account_type
  after insert or update of membership_role on public.company_members
  for each row execute function public.record_company_owner_account_type();

-- Backfill only explicit, provable evidence; other legacy users remain unclassified.
insert into public.user_account_types(user_id,account_type,source)
select p.id,
  case u.raw_user_meta_data ->> 'registration_audience'
    when 'candidate' then 'candidate'::public.account_type
    when 'employer' then 'employer'::public.account_type
  end,
  'backfill_auth_metadata'
from public.profiles p join auth.users u on u.id=p.id
where u.raw_user_meta_data ->> 'registration_audience' in ('candidate','employer')
on conflict(user_id,account_type) do nothing;

insert into public.user_account_types(user_id,account_type,source)
select cp.user_id,'candidate'::public.account_type,'backfill_candidate_profile'
from public.candidate_profiles cp on conflict(user_id,account_type) do nothing;

insert into public.user_account_types(user_id,account_type,source)
select distinct cm.user_id,'employer'::public.account_type,'backfill_company_owner'
from public.company_members cm where cm.membership_role='owner'
on conflict(user_id,account_type) do nothing;

create or replace function public.activate_user_account_type(_account_type public.account_type)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then raise exception 'Authentication is required.' using errcode='42501'; end if;
  if _account_type is null then raise exception 'A valid workspace type is required.' using errcode='22023'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_user_id and p.status='active') then
    raise exception 'An active account is required.' using errcode='42501';
  end if;
  insert into public.user_account_types(user_id,account_type,source)
  values(v_user_id,_account_type,'workspace_activation')
  on conflict(user_id,account_type) do nothing;
end;
$function$;
revoke all on function public.activate_user_account_type(public.account_type) from public,anon,authenticated;
grant execute on function public.activate_user_account_type(public.account_type) to authenticated;

create or replace function public.admin_list_user_account_types(
  _search text default null,
  _filter text default 'all',
  _limit integer default 50,
  _offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_search text := pg_catalog.left(pg_catalog.btrim(coalesce(_search,'')),80);
  v_filter text := coalesce(_filter,'all');
  v_limit integer := greatest(1,least(coalesce(_limit,50),100));
  v_offset integer := greatest(0,least(coalesce(_offset,0),100000));
  v_result jsonb;
begin
  if not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.' using errcode='42501';
  end if;
  if v_filter not in ('all','candidate_only','employer_only','both','unclassified') then
    raise exception 'The account type filter is invalid.' using errcode='22023';
  end if;

  with base_rows as (
    select
      p.id as user_id,u.email,(u.email_confirmed_at is not null) as email_confirmed,
      p.display_name,p.locale,p.status as account_status,p.created_at as registered_at,
      coalesce(t.account_types,array[]::public.account_type[]) as account_types,
      coalesce(t.registration_evidence,'[]'::jsonb) as registration_evidence,
      exists(select 1 from public.candidate_profiles cp where cp.user_id=p.id) as has_candidate_profile,
      coalesce(m.active_memberships,0)::integer as active_company_memberships,
      coalesce(m.active_owned_companies,0)::integer as active_owned_companies
    from public.profiles p join auth.users u on u.id=p.id
    left join lateral (
      select
        pg_catalog.array_agg(x.account_type order by x.account_type) as account_types,
        pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'account_type',x.account_type,'source',x.source,'created_at',x.created_at
        ) order by x.created_at,x.account_type) as registration_evidence
      from public.user_account_types x where x.user_id=p.id
    ) t on true
    left join lateral (
      select
        pg_catalog.count(*) filter(where cm.status='active') as active_memberships,
        pg_catalog.count(*) filter(where cm.status='active' and cm.membership_role='owner') as active_owned_companies
      from public.company_members cm where cm.user_id=p.id
    ) m on true
  ),
  classified_rows as (
    select base_rows.*,
      case
        when 'candidate'::public.account_type=any(account_types)
         and 'employer'::public.account_type=any(account_types) then 'both'
        when 'candidate'::public.account_type=any(account_types) then 'candidate_only'
        when 'employer'::public.account_type=any(account_types) then 'employer_only'
        else 'unclassified'
      end as classification
    from base_rows
  ),
  filtered_rows as (
    select * from classified_rows
    where (v_filter='all' or classification=v_filter)
      and (v_search='' or pg_catalog.strpos(
        pg_catalog.lower(pg_catalog.concat_ws(' ',display_name,email,user_id::text)),
        pg_catalog.lower(v_search)
      )>0)
  )
  select pg_catalog.jsonb_build_object(
    'items',coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page_row))
      from (
        select * from filtered_rows order by registered_at desc,user_id
        limit v_limit offset v_offset
      ) page_row
    ),'[]'::jsonb),
    'total_count',(select pg_catalog.count(*) from filtered_rows),
    'summary',(
      select pg_catalog.jsonb_build_object(
        'candidate_only',pg_catalog.count(*) filter(where classification='candidate_only'),
        'employer_only',pg_catalog.count(*) filter(where classification='employer_only'),
        'both',pg_catalog.count(*) filter(where classification='both'),
        'unclassified',pg_catalog.count(*) filter(where classification='unclassified'),
        'total',pg_catalog.count(*)
      ) from classified_rows
    )
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.admin_list_user_account_types(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.admin_list_user_account_types(text,text,integer,integer) to authenticated;
commit;
