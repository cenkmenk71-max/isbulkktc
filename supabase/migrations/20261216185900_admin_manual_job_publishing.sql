-- Admin-only manual publishing: bypass employer package/company-verification gates
-- without weakening the employer publishing RPC or its authorization boundary.
alter table public.jobs
  add column if not exists admin_published boolean not null default false;

create or replace function public.admin_publish_approved_job(_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_assurance_level text := (select auth.jwt() ->> 'aal');
  v_job public.jobs%rowtype;
  v_now timestamptz := pg_catalog.now();
  v_notif_id uuid;
begin
  if v_actor is null
     or coalesce(v_assurance_level, '') <> 'aal2'
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = _job_id
  for update;

  if not found or v_job.publication_source <> 'platform' then
    raise exception 'The platform job was not found.'
      using errcode = 'P0002';
  end if;
  if v_job.status <> 'approved' then
    raise exception 'Only approved jobs can be manually published.'
      using errcode = '22023';
  end if;

  update public.jobs
  set status = 'published',
      admin_published = true,
      published_at = v_now,
      expires_at = v_now + interval '30 days',
      updated_at = v_now
  where id = _job_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'job.admin_published', 'job', _job_id,
    pg_catalog.jsonb_build_object(
      'company_id', v_job.company_id,
      'duration_days', 30,
      'bypassed_package', true,
      'bypassed_company_verification', true
    )
  );

  for v_notif_id in
    insert into public.job_match_notifications (user_id, job_id, match_score)
    select cp.user_id, _job_id, 100
    from public.candidate_profiles cp
    join public.profiles p on p.id = cp.user_id
    where cp.visibility = 'public'
      and p.status = 'active'
      and exists (
        select 1 from pg_catalog.unnest(cp.skills) skill
        where v_job.title ilike '%' || skill || '%'
           or v_job.summary ilike '%' || skill || '%'
      )
    returning id
  loop
    insert into public.job_match_email_outbox(notification_id)
    values (v_notif_id);
  end loop;
end;
$function$;

revoke all on function public.admin_publish_approved_job(uuid) from public, anon, authenticated;
grant execute on function public.admin_publish_approved_job(uuid) to authenticated;

-- Keep employer publishing unchanged. Only admin_published records receive the
-- public visibility exception for an unverified company.
do $migration$
declare
  v_definition text;
  v_old_guard text;
  v_new_guard text;
begin
  -- Reconcile both a fresh database (old guard) and a database where this
  -- migration's effects have already been applied (new guard). This makes the
  -- migration safe when its ledger version is corrected to the production ID.
  v_old_guard := 'and c.verification_status = ''verified''';
  v_new_guard := 'and (c.verification_status = ''verified'' or j.admin_published)';

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  if pg_catalog.strpos(v_definition, v_new_guard) = 0 then
    if pg_catalog.strpos(v_definition, v_old_guard) = 0 then
      raise exception 'Expected company-verification guard was not found in search_public_jobs.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old_guard, v_new_guard);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  if pg_catalog.strpos(v_definition, v_new_guard) = 0 then
    if pg_catalog.strpos(v_definition, v_old_guard) = 0 then
      raise exception 'Expected company-verification guard was not found in get_public_job_details.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old_guard, v_new_guard);
    execute v_definition;
  end if;

  v_old_guard := 'c.verification_status = ''verified''';
  v_new_guard := '(c.verification_status = ''verified'' or j.admin_published)';
  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_job_previews(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  if pg_catalog.strpos(v_definition, v_new_guard) = 0 then
    if pg_catalog.strpos(v_definition, v_old_guard) = 0 then
      raise exception 'Expected company-verification guard was not found in search_public_job_previews.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old_guard, v_new_guard);
    execute v_definition;
  end if;
end;
$migration$;

-- The companies-with-current-jobs section includes active platform listings,
-- including admin-published listings. Source-site provenance remains intact.
create or replace function public.search_public_job_companies()
returns table(
  company_name text,
  company_slug text,
  active_job_count bigint,
  profile_description text,
  categories text[],
  website text,
  municipality text,
  source_profile_url text,
  logo_url text,
  source_sites text[],
  source_listing_url text
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    c.name,
    c.slug,
    pg_catalog.count(*) as active_job_count,
    nullif(
      case
        when public.can_view_employer_contacts() then c.profile_description
        else public.redact_unregistered_job_contacts(c.profile_description)
      end,
      ''
    ),
    c.categories,
    c.website,
    c.municipality,
    case when bool_or(j.publication_source = 'source_site')
      then c.source_profile_url else null end,
    case
      when bool_or(j.publication_source = 'source_site') then c.logo_url
      when c.verification_status = 'verified' then c.verified_logo_url
      else null
    end,
    coalesce(
      pg_catalog.array_agg(distinct si.source order by si.source)
        filter (where si.source is not null),
      array[]::text[]
    ),
    pg_catalog.min(
      case
        when si.source = 'iskibris'
          and si.source_job_id ~ '^[0-9]{1,18}$'
          then 'https://www.iskibris.com/jobs/' || si.source_job_id
        when si.source = 'isbulkibris'
          and si.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then 'https://isbulkibris.com/jobs/' || si.source_job_id
        else null
      end
    )
  from public.jobs j
  join public.companies c on c.id = j.company_id
  left join public.job_source_imports si on si.job_id = j.id
  where j.status = 'published'
    and j.published_at <= pg_catalog.now()
    and j.expires_at > pg_catalog.now()
    and (
      (j.publication_source = 'platform'
        and (c.verification_status = 'verified' or j.admin_published))
      or (j.publication_source = 'source_site' and public.is_public_source_job(j.id))
    )
  group by c.id, c.name, c.slug, c.profile_description, c.categories,
    c.website, c.municipality, c.source_profile_url, c.logo_url,
    c.verified_logo_url, c.verification_status
  order by c.name collate "C", c.slug;
$function$;

revoke all on function public.search_public_job_companies() from public, anon;
grant execute on function public.search_public_job_companies() to anon, authenticated;
