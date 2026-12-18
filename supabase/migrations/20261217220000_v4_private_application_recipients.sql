-- Move employer CV recipients out of the public jobs row.
-- Public application_contact_email remains an ordinary listing contact field;
-- direct CV delivery destinations are private and visible only through the
-- MFA/AAL2-gated admin RPCs or the server-side outbox worker.

create table if not exists public.admin_job_application_recipients (
  job_id uuid primary key references public.jobs(id) on delete cascade,
  recipient_email text not null,
  configured_by uuid not null references auth.users(id) on delete restrict,
  configured_at timestamptz not null default now(),
  constraint admin_job_application_recipient_email_check
    check (
      recipient_email = lower(btrim(recipient_email))
      and char_length(recipient_email) between 6 and 254
      and recipient_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    )
);

comment on table public.admin_job_application_recipients is
  'Private job-scoped CV delivery recipients. Read and write only through MFA-gated admin RPCs and SECURITY DEFINER application workers.';
alter table public.admin_job_application_recipients enable row level security;
revoke all on table public.admin_job_application_recipients from public, anon, authenticated, service_role;

-- Move legacy admin delivery addresses to the private table before clearing
-- the overloaded public jobs column. Never infer an HR address from public
-- company contact data; only migrate addresses previously selected by an admin.
insert into public.admin_job_application_recipients (
  job_id, recipient_email, configured_by
)
select
  j.id,
  lower(btrim(j.application_contact_email)),
  coalesce(j.reviewed_by, j.created_by)
from public.jobs j
where j.admin_application_delivery = true
  and j.application_contact_email is not null
  and char_length(btrim(j.application_contact_email)) between 6 and 254
  and btrim(j.application_contact_email) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+
create or replace function public.admin_list_application_delivery_jobs(_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := greatest(1, least(coalesce(_limit, 100), 200));
  v_items jsonb;
  v_total integer;
begin
  if not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  with job_rows as (
    select
      j.id as job_id,
      j.title as job_title,
      j.status as job_status,
      j.admin_published,
      j.admin_application_delivery,
      recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,
      count(a.id)::integer as application_count,
      count(a.id) filter(where a.resume_id is not null)::integer as with_resume_count,
      count(a.id) filter(where a.resume_id is null)::integer as without_resume_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = recipient.recipient_email
          and outbox.sent_at is not null
      ))::integer as provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = recipient.recipient_email
          and outbox.delivery_status = 'delivered'
      ))::integer as delivered_count
    from public.jobs j
    join public.companies c on c.id = j.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = j.id
    left join public.applications a
      on a.job_id = j.id
     and a.status in ('submitted','reviewing','shortlisted')
     and a.created_at >= now() - interval '180 days'
    where j.publication_source = 'platform'
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = j.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
      and (
        j.admin_published
        or j.admin_application_delivery
        or j.status = 'approved'
        or exists (
          select 1
          from public.applications recent
          where recent.job_id = j.id
            and recent.status in ('submitted','reviewing','shortlisted')
            and recent.created_at >= now() - interval '180 days'
        )
      )
    group by j.id, j.title, j.status, j.admin_published,
      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name
  )
  select
    count(*)::integer,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'job_id', page.job_id,
            'job_title', page.job_title,
            'job_status', page.job_status,
            'company_name', page.company_name,
            'admin_published', page.admin_published,
            'admin_application_delivery', page.admin_application_delivery,
            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,
            'with_resume_count', page.with_resume_count,
            'without_resume_count', page.without_resume_count,
            'provider_accepted_count', page.provider_accepted_count,
            'delivered_count', page.delivered_count
          )
          order by page.application_count desc, page.created_at desc, page.job_id
        )
        from (
          select * from job_rows
          order by application_count desc, created_at desc, job_id
          limit v_limit
        ) page
      ),
      '[]'::jsonb
    )
  into v_total, v_items
  from job_rows;

  return jsonb_build_object('totalCount', v_total, 'items', v_items);
end;
$function$;

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(_recipient_email, '')));
  v_job public.jobs%rowtype;
  v_queued integer := 0;
  v_without_resume integer := 0;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _job_id is null
     or char_length(v_email) < 6
     or char_length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'A valid application e-mail address is required.'
      using errcode = '22023';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = _job_id and j.publication_source = 'platform'
  for update;

  if not found then
    raise exception 'A platform-owned listing is required.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.company_members member
    where member.company_id = v_job.company_id
      and member.status = 'active'
      and member.membership_role in ('owner','recruiter')
  ) then
    raise exception 'A listing with an active employer account must use the normal employer delivery workflow.'
      using errcode = '42501';
  end if;

  insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
  values (_job_id, v_email, v_actor)
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        configured_by = excluded.configured_by,
        configured_at = now();

  update public.jobs
  set admin_application_delivery = true,
      updated_at = now()
  where id = _job_id;

  select count(*)::integer into v_without_resume
  from public.applications a
  where a.job_id = _job_id
    and a.status in ('submitted','reviewing','shortlisted')
    and a.created_at >= now() - interval '180 days'
    and a.resume_id is null;

  insert into public.direct_application_email_outbox(application_id, recipient_email)
  select a.id, v_email
  from public.applications a
  join public.resumes r on r.id = a.resume_id
  where a.job_id = _job_id
    and a.status in ('submitted','reviewing','shortlisted')
    and a.created_at >= now() - interval '180 days'
    and r.status in ('uploaded','parsed')
    and r.mime_type = 'application/pdf'
    and r.file_size_bytes between 1 and 26214400
  on conflict (application_id, recipient_email) do nothing;
  get diagnostics v_queued = row_count;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'recipient_configured', true,
      'existing_applications_queued', v_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_queued,
    'withoutResume', v_without_resume,
    'recipientConfigured', true
  );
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
  v_application_email text;
  v_job_id uuid;
  v_count integer := 0;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;
  if _jobs is null or jsonb_typeof(_jobs) is distinct from 'array'
     or jsonb_array_length(_jobs) not between 1 and 25 then
    raise exception 'Between 1 and 25 listings are required.'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(_jobs)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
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
    v_title := btrim(coalesce(v_item ->> 'title',''));
    v_slug := lower(btrim(coalesce(v_item ->> 'slug','')));
    v_summary := btrim(coalesce(v_item ->> 'summary',''));
    v_description := btrim(coalesce(v_item ->> 'description',''));
    v_requirements := btrim(coalesce(v_item ->> 'requirements',''));
    v_responsibilities := btrim(coalesce(v_item ->> 'responsibilities',''));
    v_job_type := v_item ->> 'jobType';
    v_workplace_mode := v_item ->> 'workplaceMode';
    v_district := nullif(btrim(coalesce(v_item ->> 'district','')),'');
    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));

    if char_length(v_title) not between 5 and 140
       or char_length(v_slug) not between 2 and 100
       or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       or char_length(v_summary) not between 20 and 500
       or char_length(v_description) not between 50 and 20000
       or char_length(v_requirements) > 10000
       or char_length(v_responsibilities) > 10000
       or v_job_type not in ('full_time','part_time','contract','temporary','internship','freelance')
       or v_workplace_mode not in ('on_site','hybrid','remote')
       or (v_district is not null and v_district not in ('Lefkoşa','Mağusa','Girne','İskele','Güzelyurt','Lefke'))
       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'One or more listing fields or the application e-mail are invalid.'
        using errcode = '22023';
    end if;

    if not exists(select 1 from public.companies c where c.id = v_company_id) then
      raise exception 'A selected company does not exist.'
        using errcode = '22023';
    end if;

    insert into public.jobs(
      company_id, created_by, title, slug, summary, description, requirements,
      responsibilities, job_type, workplace_mode, district, status,
      publication_source, admin_application_delivery
    ) values (
      v_company_id, v_actor, v_title, v_slug, v_summary, v_description, v_requirements,
      v_responsibilities, v_job_type, v_workplace_mode, v_district, 'pending_review',
      'platform', true
    ) returning id into v_job_id;

    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);

    insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
    values (
      v_actor, 'job.admin_created', 'job', v_job_id,
      jsonb_build_object(
        'company_id', v_company_id,
        'status', 'pending_review',
        'publication_source', 'platform',
        'application_delivery_configured', true
      )
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

create or replace function public.admin_publish_approved_job(_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_job public.jobs%rowtype;
  v_now timestamptz := now();
  v_notif_id uuid;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active MFA-verified platform administrator is required.'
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
  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
     ) then
    raise exception 'A private application delivery e-mail must be configured before admin publication.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.company_members member
    where member.company_id = v_job.company_id
      and member.status = 'active'
      and member.membership_role in ('owner','recruiter')
  ) then
    raise exception 'A listing with an active employer account must use the normal employer publication workflow.'
      using errcode = '42501';
  end if;

  update public.jobs
  set status='published',
      admin_published=true,
      published_at=v_now,
      expires_at=v_now+interval '30 days',
      updated_at=v_now
  where id=_job_id;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor,'job.admin_published','job',_job_id,
    jsonb_build_object(
      'company_id',v_job.company_id,
      'duration_days',30,
      'bypassed_package',true,
      'bypassed_company_verification',true,
      'application_delivery_configured',true
    )
  );

  for v_notif_id in
    insert into public.job_match_notifications(user_id,job_id,match_score)
    select cp.user_id,_job_id,100
    from public.candidate_profiles cp
    join public.profiles p on p.id=cp.user_id
    where cp.visibility='public'
      and p.status='active'
      and exists(
        select 1 from pg_catalog.unnest(cp.skills) skill
        where v_job.title ilike '%' || skill || '%'
           or v_job.summary ilike '%' || skill || '%'
      )
    returning id
  loop
    insert into public.job_match_email_outbox(notification_id)
    values(v_notif_id);
  end loop;
end;
$function$;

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
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_application_id uuid;
  v_event_id uuid;
  v_company_id uuid;
  v_email text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_application_delivery_configured boolean;
  v_has_active_employer boolean;
  v_recipient_email text;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not exists(select 1 from public.candidate_profiles cp where cp.user_id = v_actor)
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  if _cover_letter is null
     or char_length(_cover_letter) > 5000
     or _share_contact_email is null then
    raise exception 'The application details are invalid.'
      using errcode = '22023';
  end if;
  if _resume_id is null then
    raise exception 'A CV must be attached to an application.'
      using errcode = '22023';
  end if;

  select r.candidate_id, r.status
    into v_resume_candidate_id, v_resume_status
  from public.resumes r
  where r.id = _resume_id;
  if not found or v_resume_candidate_id is distinct from v_actor then
    raise exception 'The selected CV does not belong to this candidate.'
      using errcode = '22023';
  end if;
  if v_resume_status not in ('uploaded','parsed') then
    raise exception 'The selected CV is not available for applications.'
      using errcode = '22023';
  end if;

  select
    j.company_id,
    (j.admin_published or j.admin_application_delivery),
    j.admin_application_delivery,
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email
  into
    v_company_id,
    v_admin_listing,
    v_application_delivery_configured,
    v_has_active_employer,
    v_recipient_email
  from public.jobs j
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where j.id = _job_id
    and j.status = 'published'
    and j.published_at <= now()
    and j.expires_at > now()
    and j.publication_source = 'platform'
    and (c.verification_status = 'verified' or j.admin_published);

  if v_company_id is null then
    raise exception 'The job is not open for applications.'
      using errcode = '22023';
  end if;

  v_admin_delivery := v_admin_listing and not coalesce(v_has_active_employer, false);

  if not v_admin_delivery and not coalesce(v_has_active_employer, false) then
    raise exception 'The employer account is not ready to receive applications.'
      using errcode = '22023';
  end if;

  if v_admin_delivery and (
       not coalesce(v_application_delivery_configured, false)
       or v_recipient_email is null
       or char_length(v_recipient_email) > 254
       or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ) then
    raise exception 'This admin listing is not accepting applications until its delivery e-mail is configured.'
      using errcode = '22023';
  end if;

  insert into public.applications(job_id, candidate_id, cover_letter, resume_id)
  values (_job_id, v_actor, btrim(_cover_letter), _resume_id)
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (v_application_id, lower(btrim(v_recipient_email)));
  else
    for v_member in
      select cm.user_id
      from public.company_members cm
      where cm.company_id = v_company_id
        and cm.status = 'active'
        and cm.membership_role in ('owner','recruiter')
    loop
      perform public.enqueue_application_notification(v_member.user_id, v_event_id);
    end loop;
  end if;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor, 'application.submitted', 'application', v_application_id,
    jsonb_build_object(
      'job_id', _job_id,
      'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end
    )
  );
  return v_application_id;
end;
$function$;

create or replace function public.attach_resume_to_application(
  _application_id uuid,
  _resume_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_application public.applications%rowtype;
  v_resume public.resumes%rowtype;
  v_job public.jobs%rowtype;
  v_recipient_email text;
  v_queued boolean := false;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not exists(select 1 from public.candidate_profiles cp where cp.user_id = v_actor) then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  select * into v_application
  from public.applications a
  where a.id = _application_id and a.candidate_id = v_actor
  for update;
  if not found then
    raise exception 'The application does not belong to this candidate.'
      using errcode = '42501';
  end if;
  if v_application.resume_id is not null then
    raise exception 'This application already has a CV attached.'
      using errcode = '22023';
  end if;

  select * into v_resume
  from public.resumes r
  where r.id = _resume_id and r.candidate_id = v_actor
    and r.status in ('uploaded','parsed')
    and r.mime_type = 'application/pdf'
    and r.file_size_bytes between 1 and 26214400;
  if not found then
    raise exception 'The selected CV is not available for this candidate.'
      using errcode = '22023';
  end if;

  update public.applications
  set resume_id = _resume_id, updated_at = now()
  where id = _application_id and candidate_id = v_actor and resume_id is null;

  select * into v_job
  from public.jobs j
  where j.id = v_application.job_id;

  select recipient.recipient_email
    into v_recipient_email
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and v_recipient_email is not null
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (_application_id, v_recipient_email)
    on conflict (application_id, recipient_email) do nothing;
    v_queued := found;
  end if;

  return v_queued;
end;
$function$;

  and coalesce(j.reviewed_by, j.created_by) is not null
  and exists (
    select 1
    from auth.users u
    where u.id = coalesce(j.reviewed_by, j.created_by)
  )
on conflict (job_id) do nothing;

-- This column is directly selectable by authenticated users in the current
-- schema. The admin CV destination must never remain there.
update public.jobs
set application_contact_email = null,
    updated_at = now()
where admin_application_delivery = true
  and application_contact_email is not null;

create or replace function public.admin_list_application_delivery_jobs(_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := greatest(1, least(coalesce(_limit, 100), 200));
  v_items jsonb;
  v_total integer;
begin
  if not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  with job_rows as (
    select
      j.id as job_id,
      j.title as job_title,
      j.status as job_status,
      j.admin_published,
      j.admin_application_delivery,
      recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,
      count(a.id)::integer as application_count,
      count(a.id) filter(where a.resume_id is not null)::integer as with_resume_count,
      count(a.id) filter(where a.resume_id is null)::integer as without_resume_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = recipient.recipient_email
          and outbox.sent_at is not null
      ))::integer as provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = recipient.recipient_email
          and outbox.delivery_status = 'delivered'
      ))::integer as delivered_count
    from public.jobs j
    join public.companies c on c.id = j.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = j.id
    left join public.applications a
      on a.job_id = j.id
     and a.status in ('submitted','reviewing','shortlisted')
     and a.created_at >= now() - interval '180 days'
    where j.publication_source = 'platform'
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = j.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
      and (
        j.admin_published
        or j.admin_application_delivery
        or j.status = 'approved'
        or exists (
          select 1
          from public.applications recent
          where recent.job_id = j.id
            and recent.status in ('submitted','reviewing','shortlisted')
            and recent.created_at >= now() - interval '180 days'
        )
      )
    group by j.id, j.title, j.status, j.admin_published,
      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name
  )
  select
    count(*)::integer,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'job_id', page.job_id,
            'job_title', page.job_title,
            'job_status', page.job_status,
            'company_name', page.company_name,
            'admin_published', page.admin_published,
            'admin_application_delivery', page.admin_application_delivery,
            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,
            'with_resume_count', page.with_resume_count,
            'without_resume_count', page.without_resume_count,
            'provider_accepted_count', page.provider_accepted_count,
            'delivered_count', page.delivered_count
          )
          order by page.application_count desc, page.created_at desc, page.job_id
        )
        from (
          select * from job_rows
          order by application_count desc, created_at desc, job_id
          limit v_limit
        ) page
      ),
      '[]'::jsonb
    )
  into v_total, v_items
  from job_rows;

  return jsonb_build_object('totalCount', v_total, 'items', v_items);
end;
$function$;

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(_recipient_email, '')));
  v_job public.jobs%rowtype;
  v_queued integer := 0;
  v_without_resume integer := 0;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _job_id is null
     or char_length(v_email) < 6
     or char_length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'A valid application e-mail address is required.'
      using errcode = '22023';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = _job_id and j.publication_source = 'platform'
  for update;

  if not found then
    raise exception 'A platform-owned listing is required.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.company_members member
    where member.company_id = v_job.company_id
      and member.status = 'active'
      and member.membership_role in ('owner','recruiter')
  ) then
    raise exception 'A listing with an active employer account must use the normal employer delivery workflow.'
      using errcode = '42501';
  end if;

  insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
  values (_job_id, v_email, v_actor)
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        configured_by = excluded.configured_by,
        configured_at = now();

  update public.jobs
  set admin_application_delivery = true,
      updated_at = now()
  where id = _job_id;

  select count(*)::integer into v_without_resume
  from public.applications a
  where a.job_id = _job_id
    and a.status in ('submitted','reviewing','shortlisted')
    and a.created_at >= now() - interval '180 days'
    and a.resume_id is null;

  insert into public.direct_application_email_outbox(application_id, recipient_email)
  select a.id, v_email
  from public.applications a
  join public.resumes r on r.id = a.resume_id
  where a.job_id = _job_id
    and a.status in ('submitted','reviewing','shortlisted')
    and a.created_at >= now() - interval '180 days'
    and r.status in ('uploaded','parsed')
    and r.mime_type = 'application/pdf'
    and r.file_size_bytes between 1 and 26214400
  on conflict (application_id, recipient_email) do nothing;
  get diagnostics v_queued = row_count;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'recipient_configured', true,
      'existing_applications_queued', v_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_queued,
    'withoutResume', v_without_resume,
    'recipientConfigured', true
  );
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
  v_application_email text;
  v_job_id uuid;
  v_count integer := 0;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;
  if _jobs is null or jsonb_typeof(_jobs) is distinct from 'array'
     or jsonb_array_length(_jobs) not between 1 and 25 then
    raise exception 'Between 1 and 25 listings are required.'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(_jobs)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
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
    v_title := btrim(coalesce(v_item ->> 'title',''));
    v_slug := lower(btrim(coalesce(v_item ->> 'slug','')));
    v_summary := btrim(coalesce(v_item ->> 'summary',''));
    v_description := btrim(coalesce(v_item ->> 'description',''));
    v_requirements := btrim(coalesce(v_item ->> 'requirements',''));
    v_responsibilities := btrim(coalesce(v_item ->> 'responsibilities',''));
    v_job_type := v_item ->> 'jobType';
    v_workplace_mode := v_item ->> 'workplaceMode';
    v_district := nullif(btrim(coalesce(v_item ->> 'district','')),'');
    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));

    if char_length(v_title) not between 5 and 140
       or char_length(v_slug) not between 2 and 100
       or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       or char_length(v_summary) not between 20 and 500
       or char_length(v_description) not between 50 and 20000
       or char_length(v_requirements) > 10000
       or char_length(v_responsibilities) > 10000
       or v_job_type not in ('full_time','part_time','contract','temporary','internship','freelance')
       or v_workplace_mode not in ('on_site','hybrid','remote')
       or (v_district is not null and v_district not in ('Lefkoşa','Mağusa','Girne','İskele','Güzelyurt','Lefke'))
       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'One or more listing fields or the application e-mail are invalid.'
        using errcode = '22023';
    end if;

    if not exists(select 1 from public.companies c where c.id = v_company_id) then
      raise exception 'A selected company does not exist.'
        using errcode = '22023';
    end if;

    insert into public.jobs(
      company_id, created_by, title, slug, summary, description, requirements,
      responsibilities, job_type, workplace_mode, district, status,
      publication_source, admin_application_delivery
    ) values (
      v_company_id, v_actor, v_title, v_slug, v_summary, v_description, v_requirements,
      v_responsibilities, v_job_type, v_workplace_mode, v_district, 'pending_review',
      'platform', true
    ) returning id into v_job_id;

    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);

    insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
    values (
      v_actor, 'job.admin_created', 'job', v_job_id,
      jsonb_build_object(
        'company_id', v_company_id,
        'status', 'pending_review',
        'publication_source', 'platform',
        'application_delivery_configured', true
      )
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

create or replace function public.admin_publish_approved_job(_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_job public.jobs%rowtype;
  v_now timestamptz := now();
  v_notif_id uuid;
begin
  if v_actor is null
     or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active MFA-verified platform administrator is required.'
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
  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
     )
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    raise exception 'A verified application delivery e-mail must be configured before publication.'
      using errcode = '22023';
  end if;

  update public.jobs
  set status='published',
      admin_published=true,
      published_at=v_now,
      expires_at=v_now+interval '30 days',
      updated_at=v_now
  where id=_job_id;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor,'job.admin_published','job',_job_id,
    jsonb_build_object(
      'company_id',v_job.company_id,
      'duration_days',30,
      'bypassed_package',true,
      'bypassed_company_verification',true,
      'application_delivery_configured',true
    )
  );

  for v_notif_id in
    insert into public.job_match_notifications(user_id,job_id,match_score)
    select cp.user_id,_job_id,100
    from public.candidate_profiles cp
    join public.profiles p on p.id=cp.user_id
    where cp.visibility='public'
      and p.status='active'
      and exists(
        select 1 from pg_catalog.unnest(cp.skills) skill
        where v_job.title ilike '%' || skill || '%'
           or v_job.summary ilike '%' || skill || '%'
      )
    returning id
  loop
    insert into public.job_match_email_outbox(notification_id)
    values(v_notif_id);
  end loop;
end;
$function$;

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
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_application_id uuid;
  v_event_id uuid;
  v_company_id uuid;
  v_email text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_application_delivery_configured boolean;
  v_has_active_employer boolean;
  v_recipient_email text;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not exists(select 1 from public.candidate_profiles cp where cp.user_id = v_actor)
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  if _cover_letter is null
     or char_length(_cover_letter) > 5000
     or _share_contact_email is null then
    raise exception 'The application details are invalid.'
      using errcode = '22023';
  end if;
  if _resume_id is null then
    raise exception 'A CV must be attached to an application.'
      using errcode = '22023';
  end if;

  select r.candidate_id, r.status
    into v_resume_candidate_id, v_resume_status
  from public.resumes r
  where r.id = _resume_id;
  if not found or v_resume_candidate_id is distinct from v_actor then
    raise exception 'The selected CV does not belong to this candidate.'
      using errcode = '22023';
  end if;
  if v_resume_status not in ('uploaded','parsed') then
    raise exception 'The selected CV is not available for applications.'
      using errcode = '22023';
  end if;

  select
    j.company_id,
    (j.admin_published or j.admin_application_delivery),
    j.admin_application_delivery,
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email
  into
    v_company_id,
    v_admin_listing,
    v_application_delivery_configured,
    v_has_active_employer,
    v_recipient_email
  from public.jobs j
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where j.id = _job_id
    and j.status = 'published'
    and j.published_at <= now()
    and j.expires_at > now()
    and j.publication_source = 'platform'
    and (c.verification_status = 'verified' or j.admin_published);

  if v_company_id is null then
    raise exception 'The job is not open for applications.'
      using errcode = '22023';
  end if;

  v_admin_delivery := v_admin_listing and not coalesce(v_has_active_employer, false);

  if not v_admin_delivery and not coalesce(v_has_active_employer, false) then
    raise exception 'The employer account is not ready to receive applications.'
      using errcode = '22023';
  end if;

  if v_admin_delivery and (
       not coalesce(v_application_delivery_configured, false)
       or v_recipient_email is null
       or char_length(v_recipient_email) > 254
       or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ) then
    raise exception 'This admin listing is not accepting applications until its delivery e-mail is configured.'
      using errcode = '22023';
  end if;

  insert into public.applications(job_id, candidate_id, cover_letter, resume_id)
  values (_job_id, v_actor, btrim(_cover_letter), _resume_id)
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (v_application_id, lower(btrim(v_recipient_email)));
  else
    for v_member in
      select cm.user_id
      from public.company_members cm
      where cm.company_id = v_company_id
        and cm.status = 'active'
        and cm.membership_role in ('owner','recruiter')
    loop
      perform public.enqueue_application_notification(v_member.user_id, v_event_id);
    end loop;
  end if;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor, 'application.submitted', 'application', v_application_id,
    jsonb_build_object(
      'job_id', _job_id,
      'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end
    )
  );
  return v_application_id;
end;
$function$;

create or replace function public.attach_resume_to_application(
  _application_id uuid,
  _resume_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_application public.applications%rowtype;
  v_resume public.resumes%rowtype;
  v_job public.jobs%rowtype;
  v_recipient_email text;
  v_queued boolean := false;
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not exists(select 1 from public.candidate_profiles cp where cp.user_id = v_actor) then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  select * into v_application
  from public.applications a
  where a.id = _application_id and a.candidate_id = v_actor
  for update;
  if not found then
    raise exception 'The application does not belong to this candidate.'
      using errcode = '42501';
  end if;
  if v_application.resume_id is not null then
    raise exception 'This application already has a CV attached.'
      using errcode = '22023';
  end if;

  select * into v_resume
  from public.resumes r
  where r.id = _resume_id and r.candidate_id = v_actor
    and r.status in ('uploaded','parsed')
    and r.mime_type = 'application/pdf'
    and r.file_size_bytes between 1 and 26214400;
  if not found then
    raise exception 'The selected CV is not available for this candidate.'
      using errcode = '22023';
  end if;

  update public.applications
  set resume_id = _resume_id, updated_at = now()
  where id = _application_id and candidate_id = v_actor and resume_id is null;

  select * into v_job
  from public.jobs j
  where j.id = v_application.job_id;

  select recipient.recipient_email
    into v_recipient_email
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and v_recipient_email is not null
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (_application_id, v_recipient_email)
    on conflict (application_id, recipient_email) do nothing;
    v_queued := found;
  end if;

  return v_queued;
end;
$function$;
