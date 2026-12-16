-- Atomic, auditable platform-admin job moderation tools.
-- These procedures intentionally operate only on platform-owned records.
-- Every call independently enforces an active AAL2 platform administrator.

begin;

create or replace function public.admin_bulk_review_jobs(
  _job_ids uuid[],
  _decision text,
  _review_note text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_count integer;
  v_unique_count integer;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _job_ids is null
     or pg_catalog.cardinality(_job_ids) < 1
     or pg_catalog.cardinality(_job_ids) > 50
     or pg_catalog.array_position(_job_ids, null::uuid) is not null
     or _decision not in ('approved', 'rejected')
     or _decision is null
     or pg_catalog.char_length(coalesce(_review_note, '')) > 1000
     or (
       _decision = 'rejected'
       and pg_catalog.btrim(coalesce(_review_note, '')) = ''
     ) then
    raise exception 'The bulk moderation request is invalid.'
      using errcode = '22023';
  end if;

  select pg_catalog.count(distinct selected.job_id)::integer
    into v_unique_count
  from pg_catalog.unnest(_job_ids) as selected(job_id);

  if v_unique_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'Duplicate job identifiers are not allowed.'
      using errcode = '22023';
  end if;

  -- Lock all requested rows in deterministic order before validating or changing
  -- any state. A stale/mixed selection is rejected as one atomic operation.
  perform job_row.id
  from public.jobs as job_row
  where job_row.id = any(_job_ids)
  order by job_row.id
  for update;

  select pg_catalog.count(*)::integer
    into v_count
  from public.jobs as job_row
  where job_row.id = any(_job_ids)
    and job_row.status = 'pending_review'
    and job_row.publication_source = 'platform';

  if v_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'Every selected listing must still be pending platform content.'
      using errcode = '22023';
  end if;

  update public.jobs
  set status = _decision,
      moderation_note = nullif(pg_catalog.btrim(_review_note), ''),
      reviewed_by = v_actor,
      reviewed_at = pg_catalog.now()
  where id = any(_job_ids)
    and status = 'pending_review'
    and publication_source = 'platform';

  get diagnostics v_count = row_count;
  if v_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'The moderation selection changed during the operation.'
      using errcode = '40001';
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  select
    v_actor,
    'job.moderated',
    'job',
    selected.job_id,
    pg_catalog.jsonb_build_object('decision', _decision, 'bulk', true)
  from pg_catalog.unnest(_job_ids) as selected(job_id);

  return v_count;
end;
$function$;

create or replace function public.admin_bulk_delete_pending_jobs(_job_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_count integer;
  v_unique_count integer;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _job_ids is null
     or pg_catalog.cardinality(_job_ids) < 1
     or pg_catalog.cardinality(_job_ids) > 50
     or pg_catalog.array_position(_job_ids, null::uuid) is not null then
    raise exception 'The bulk deletion request is invalid.'
      using errcode = '22023';
  end if;

  select pg_catalog.count(distinct selected.job_id)::integer
    into v_unique_count
  from pg_catalog.unnest(_job_ids) as selected(job_id);

  if v_unique_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'Duplicate job identifiers are not allowed.'
      using errcode = '22023';
  end if;

  perform job_row.id
  from public.jobs as job_row
  where job_row.id = any(_job_ids)
  order by job_row.id
  for update;

  select pg_catalog.count(*)::integer
    into v_count
  from public.jobs as job_row
  where job_row.id = any(_job_ids)
    and job_row.status = 'pending_review'
    and job_row.publication_source = 'platform';

  if v_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'Only pending platform listings can be deleted.'
      using errcode = '22023';
  end if;

  -- Preserve candidate application history: deleting an applied-to job is not
  -- supported from the moderation queue, even for a platform administrator.
  if exists (
    select 1
    from public.applications as application_row
    where application_row.job_id = any(_job_ids)
  ) then
    raise exception 'A listing with applications cannot be deleted.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.job_match_notifications as match_row
    where match_row.job_id = any(_job_ids)
  ) then
    raise exception 'A listing with candidate match notifications cannot be deleted.'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  select
    v_actor,
    'job.deleted',
    'job',
    selected.job_id,
    pg_catalog.jsonb_build_object('bulk', true, 'previous_status', 'pending_review')
  from pg_catalog.unnest(_job_ids) as selected(job_id);

  delete from public.jobs as job_row
  where job_row.id = any(_job_ids)
    and job_row.status = 'pending_review'
    and job_row.publication_source = 'platform';

  get diagnostics v_count = row_count;
  if v_count <> pg_catalog.cardinality(_job_ids) then
    raise exception 'The deletion selection changed during the operation.'
      using errcode = '40001';
  end if;

  return v_count;
end;
$function$;

create or replace function public.admin_bulk_create_jobs(_jobs jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_item jsonb;
  v_company_id uuid;
  v_company_text text;
  v_title text;
  v_slug text;
  v_summary text;
  v_description text;
  v_requirements text;
  v_responsibilities text;
  v_job_type text;
  v_workplace_mode text;
  v_district text;
  v_job_id uuid;
  v_count integer := 0;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _jobs is null or pg_catalog.jsonb_typeof(_jobs) is distinct from 'array' then
    raise exception 'A JSON array of listings is required.'
      using errcode = '22023';
  end if;

  if pg_catalog.jsonb_array_length(_jobs) < 1
     or pg_catalog.jsonb_array_length(_jobs) > 25 then
    raise exception 'Between 1 and 25 listings can be created at once.'
      using errcode = '22023';
  end if;

  for v_item in
    select entry.value
    from pg_catalog.jsonb_array_elements(_jobs) as entry(value)
  loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'Every listing must be a JSON object.'
        using errcode = '22023';
    end if;

    v_company_text := v_item ->> 'companyId';
    if v_company_text is null
       or v_company_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'A valid company is required for every listing.'
        using errcode = '22023';
    end if;
    v_company_id := v_company_text::uuid;

    v_title := pg_catalog.btrim(coalesce(v_item ->> 'title', ''));
    v_slug := pg_catalog.lower(pg_catalog.btrim(coalesce(v_item ->> 'slug', '')));
    v_summary := pg_catalog.btrim(coalesce(v_item ->> 'summary', ''));
    v_description := pg_catalog.btrim(coalesce(v_item ->> 'description', ''));
    v_requirements := pg_catalog.btrim(coalesce(v_item ->> 'requirements', ''));
    v_responsibilities := pg_catalog.btrim(coalesce(v_item ->> 'responsibilities', ''));
    v_job_type := v_item ->> 'jobType';
    v_workplace_mode := v_item ->> 'workplaceMode';
    v_district := nullif(pg_catalog.btrim(coalesce(v_item ->> 'district', '')), '');

    if pg_catalog.char_length(v_title) not between 5 and 140
       or pg_catalog.char_length(v_slug) not between 2 and 100
       or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       or pg_catalog.char_length(v_summary) not between 20 and 500
       or pg_catalog.char_length(v_description) not between 50 and 20000
       or pg_catalog.char_length(v_requirements) > 10000
       or pg_catalog.char_length(v_responsibilities) > 10000
       or v_job_type not in ('full_time', 'part_time', 'contract', 'temporary', 'internship', 'freelance')
       or v_workplace_mode not in ('on_site', 'hybrid', 'remote')
       or (
         v_district is not null
         and v_district not in ('Lefkoşa', 'Mağusa', 'Girne', 'İskele', 'Güzelyurt', 'Lefke')
       ) then
      raise exception 'One or more listing fields are invalid.'
        using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.companies company_row
      where company_row.id = v_company_id
    ) then
      raise exception 'A selected company does not exist.'
        using errcode = '22023';
    end if;

    insert into public.jobs (
      company_id,
      created_by,
      title,
      slug,
      summary,
      description,
      requirements,
      responsibilities,
      job_type,
      workplace_mode,
      district,
      status,
      publication_source
    )
    values (
      v_company_id,
      v_actor,
      v_title,
      v_slug,
      v_summary,
      v_description,
      v_requirements,
      v_responsibilities,
      v_job_type,
      v_workplace_mode,
      v_district,
      'pending_review',
      'platform'
    )
    returning id into v_job_id;

    insert into public.audit_logs (
      actor_id, action, resource_type, resource_id, metadata_redacted
    )
    values (
      v_actor,
      'job.admin_created',
      'job',
      v_job_id,
      pg_catalog.jsonb_build_object(
        'company_id', v_company_id,
        'status', 'pending_review',
        'publication_source', 'platform'
      )
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

revoke all on function public.admin_bulk_review_jobs(uuid[], text, text) from public, anon, authenticated;
revoke all on function public.admin_bulk_delete_pending_jobs(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_bulk_create_jobs(jsonb) from public, anon, authenticated;

grant execute on function public.admin_bulk_review_jobs(uuid[], text, text) to authenticated;
grant execute on function public.admin_bulk_delete_pending_jobs(uuid[]) to authenticated;
grant execute on function public.admin_bulk_create_jobs(jsonb) to authenticated;

commit;
