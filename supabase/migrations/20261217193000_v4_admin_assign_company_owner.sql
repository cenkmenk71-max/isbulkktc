-- Give platform administrators a safe way to connect an existing verified
-- directory company to the correct, already-verified employer account.
-- Public company contacts are deliberately not used as notification recipients.

create or replace function public.admin_list_unassigned_application_companies(
  _search text default null,
  _limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_search text := pg_catalog.left(pg_catalog.btrim(coalesce(_search, '')), 80);
  v_limit integer := greatest(1, least(coalesce(_limit, 50), 100));
  v_result jsonb;
  v_total bigint;
begin
  if not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  with eligible as (
    select
      company.id as company_id,
      company.name as company_name,
      company.slug,
      pg_catalog.count(application.id)::integer as application_count
    from public.companies as company
    join public.jobs as job on job.company_id = company.id
    join public.applications as application on application.job_id = job.id
    where company.verification_status = 'verified'::public.company_verification_status
      and application.status in ('submitted', 'reviewing', 'shortlisted')
      and application.created_at >= pg_catalog.now() - interval '90 days'
      and not exists (
        select 1
        from public.company_members as member
        where member.company_id = company.id
          and member.membership_role = 'owner'::public.company_role
          and member.status = 'active'::public.membership_status
      )
      and (
        v_search = ''
        or pg_catalog.strpos(
          pg_catalog.lower(pg_catalog.concat_ws(' ', company.name, company.slug)),
          pg_catalog.lower(v_search)
        ) > 0
      )
    group by company.id, company.name, company.slug
  )
  select
    pg_catalog.count(*)::bigint,
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'company_id', page.company_id,
            'company_name', page.company_name,
            'slug', page.slug,
            'application_count', page.application_count
          )
          order by page.application_count desc, page.company_name, page.company_id
        )
        from (
          select eligible.*
          from eligible
          order by eligible.application_count desc, eligible.company_name, eligible.company_id
          limit v_limit
        ) as page
      ),
      '[]'::jsonb
    )
  into v_total, v_result
  from eligible;

  return pg_catalog.jsonb_build_object(
    'totalCount', v_total,
    'items', v_result
  );
end;
$function$;

create or replace function public.admin_assign_company_owner(
  _company_id uuid,
  _employer_email text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(_employer_email, '')));
  v_match_count integer;
  v_owner_id uuid;
  v_company public.companies%rowtype;
  v_event record;
  v_queued integer := 0;
begin
  if v_actor is null
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _company_id is null
     or pg_catalog.char_length(v_email) < 6
     or pg_catalog.char_length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'A valid employer e-mail address and company are required.'
      using errcode = '22023';
  end if;

  select company.*
    into v_company
  from public.companies as company
  where company.id = _company_id
  for update;

  if not found
     or v_company.verification_status <> 'verified'::public.company_verification_status then
    raise exception 'Only an existing verified company can be assigned.'
      using errcode = '22023';
  end if;

  select pg_catalog.count(*)::integer
    into v_match_count
  from auth.users as auth_user
  join public.profiles as profile
    on profile.id = auth_user.id
   and profile.status = 'active'
  join public.user_account_types as account_type
    on account_type.user_id = auth_user.id
   and account_type.account_type = 'employer'::public.account_type
   and account_type.status = 'active'::public.account_type_status
  where pg_catalog.lower(pg_catalog.btrim(auth_user.email)) = v_email
    and auth_user.email_confirmed_at is not null;

  if v_match_count <> 1 then
    raise exception 'The address must belong to one active employer account with a verified e-mail.'
      using errcode = '22023';
  end if;

  select auth_user.id
    into v_owner_id
  from auth.users as auth_user
  join public.profiles as profile
    on profile.id = auth_user.id
   and profile.status = 'active'
  join public.user_account_types as account_type
    on account_type.user_id = auth_user.id
   and account_type.account_type = 'employer'::public.account_type
   and account_type.status = 'active'::public.account_type_status
  where pg_catalog.lower(pg_catalog.btrim(auth_user.email)) = v_email
    and auth_user.email_confirmed_at is not null
  limit 1;

  if exists (
    select 1
    from public.company_members as member
    where member.company_id = v_company.id
      and member.membership_role = 'owner'::public.company_role
      and member.status = 'active'::public.membership_status
      and member.user_id <> v_owner_id
  ) then
    raise exception 'This company already has a different active owner.'
      using errcode = '22023';
  end if;

  insert into public.company_members (
    company_id, user_id, membership_role, status, invited_by
  )
  values (
    v_company.id,
    v_owner_id,
    'owner'::public.company_role,
    'active'::public.membership_status,
    v_actor
  )
  on conflict (company_id, user_id) do update
    set membership_role = 'owner'::public.company_role,
        status = 'active'::public.membership_status,
        invited_by = v_actor;

  -- Deliver pending, recent applications only to the explicitly assigned owner.
  -- enqueue_application_notification is idempotent on (user_id,event_id).
  for v_event in
    select event_row.id
    from public.application_events as event_row
    join public.applications as application
      on application.id = event_row.application_id
    join public.jobs as job on job.id = application.job_id
    where job.company_id = v_company.id
      and event_row.event_type = 'submitted'
      and application.status in ('submitted', 'reviewing', 'shortlisted')
      and application.created_at >= pg_catalog.now() - interval '90 days'
    order by event_row.created_at, event_row.id
  loop
    perform public.enqueue_application_notification(v_owner_id, v_event.id);
    v_queued := v_queued + 1;
  end loop;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'company.owner.assigned',
    'company',
    v_company.id,
    pg_catalog.jsonb_build_object(
      'owner_user_id', v_owner_id,
      'recent_open_applications_queued', v_queued
    )
  );

  return v_queued;
end;
$function$;

revoke all on function public.admin_list_unassigned_application_companies(text, integer)
  from public, anon, authenticated;
grant execute on function public.admin_list_unassigned_application_companies(text, integer)
  to authenticated;

revoke all on function public.admin_assign_company_owner(uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_assign_company_owner(uuid, text)
  to authenticated;
