-- Admin-owned listings need an explicit, job-scoped application recipient.
-- Normal employer listings continue to require a verified company and active
-- owner/recruiter membership. Admin-owned listings bypass company/package gates
-- only when the platform admin has set the direct application e-mail.

alter table public.jobs
  add column if not exists admin_application_delivery boolean not null default false;

create table if not exists public.direct_application_email_outbox (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete restrict,
  recipient_email text not null,
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  delivery_status text not null default 'queued',
  delivered_at timestamptz,
  bounced_at timestamptz,
  last_provider_event text,
  event_received_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  constraint direct_application_email_outbox_recipient_check
    check (recipient_email = lower(btrim(recipient_email))
       and char_length(recipient_email) between 6 and 254
       and recipient_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint direct_application_email_outbox_attempt_check
    check (attempt_count between 0 and 10),
  constraint direct_application_email_outbox_delivery_status_check
    check (delivery_status in ('queued','provider_accepted','delivered','delayed','bounced','complained','failed')),
  constraint direct_application_email_outbox_error_check
    check (last_error_code is null or (char_length(last_error_code) <= 80 and last_error_code ~ '^[A-Za-z0-9_-]+$')),
  constraint direct_application_email_outbox_application_recipient_key
    unique (application_id, recipient_email)
);

create index if not exists direct_application_email_outbox_pending_idx
  on public.direct_application_email_outbox(next_attempt_at, created_at)
  where sent_at is null;

alter table public.direct_application_email_outbox enable row level security;
alter table public.direct_application_email_outbox force row level security;
revoke all on table public.direct_application_email_outbox from public, anon, authenticated;
grant select, insert, update on public.direct_application_email_outbox to service_role;

alter table public.notification_email_outbox
  add column if not exists delivery_status text not null default 'queued',
  add column if not exists delivered_at timestamptz,
  add column if not exists bounced_at timestamptz,
  add column if not exists last_provider_event text,
  add column if not exists event_received_at timestamptz;

alter table public.notification_email_outbox
  drop constraint if exists notification_email_outbox_delivery_status_check;
alter table public.notification_email_outbox
  add constraint notification_email_outbox_delivery_status_check
  check (delivery_status in ('queued','provider_accepted','delivered','delayed','bounced','complained','failed'));

update public.notification_email_outbox
set delivery_status = 'provider_accepted'
where sent_at is not null and delivery_status = 'queued';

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
      j.application_contact_email,
      j.created_at,
      c.name as company_name,
      count(a.id)::integer as application_count,
      count(a.id) filter(where a.resume_id is not null)::integer as with_resume_count,
      count(a.id) filter(where a.resume_id is null)::integer as without_resume_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = j.application_contact_email
          and outbox.sent_at is not null
      ))::integer as provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_email_outbox outbox
        where outbox.application_id = a.id
          and outbox.recipient_email = j.application_contact_email
          and outbox.delivery_status = 'delivered'
      ))::integer as delivered_count
    from public.jobs j
    join public.companies c on c.id = j.company_id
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
        or (
          j.status = 'approved'
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
        )
        or (
          exists (
            select 1 from public.applications recent
            where recent.job_id = j.id
              and recent.status in ('submitted','reviewing','shortlisted')
              and recent.created_at >= now() - interval '180 days'
          )
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
        )
      )
    group by j.id, j.title, j.status, j.admin_published,
      j.admin_application_delivery, j.application_contact_email, j.created_at, c.name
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

  update public.jobs
  set application_contact_email = v_email,
      admin_application_delivery = true,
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

create or replace function public.claim_direct_application_email_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_email text,
  candidate_name text,
  job_title text,
  company_name text,
  cover_letter text,
  resume_storage_path text,
  resume_filename text,
  resume_mime_type text,
  resume_file_size_bytes bigint
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if _batch_size not between 1 and 50 then
    raise exception 'The direct application batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_email_outbox o
    join public.applications a on a.id = o.application_id
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_email_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_email
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_email,
    coalesce(nullif(btrim(profile.display_name), ''), 'Aday')::text,
    j.title::text,
    c.name::text,
    a.cover_letter::text,
    r.storage_path::text,
    r.original_filename::text,
    r.mime_type::text,
    r.file_size_bytes::bigint
  from claimed
  join public.applications a on a.id = claimed.application_id
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  join public.profiles profile on profile.id = a.candidate_id
  join public.resumes r on r.id = a.resume_id;
end;
$function$;

create or replace function public.finish_direct_application_email(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt_count integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if _error_code is not null and (
    char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$'
  ) then
    raise exception 'The direct application error code is invalid.'
      using errcode = '22023';
  end if;

  if _error_code is null then
    if _provider_message_id is null or char_length(_provider_message_id) > 200 then
      raise exception 'The provider message identifier is invalid.'
        using errcode = '22023';
    end if;
    update public.direct_application_email_outbox
    set sent_at = now(),
        claimed_at = null,
        provider_message_id = _provider_message_id,
        delivery_status = 'provider_accepted',
        last_error_code = null
    where id = _outbox_id and sent_at is null;
  else
    select attempt_count into v_attempt_count
    from public.direct_application_email_outbox
    where id = _outbox_id and sent_at is null
    for update;
    if not found then return; end if;
    update public.direct_application_email_outbox
    set claimed_at = null,
        next_attempt_at = now() + make_interval(
          secs => least(3600, 30 * (2 ^ least(v_attempt_count, 7))::integer)
        ),
        last_error_code = _error_code,
        delivery_status = case
          when v_attempt_count >= 10 then 'failed'
          else 'queued'
        end
    where id = _outbox_id and sent_at is null;
  end if;
end;
$function$;

create or replace function public.record_application_email_delivery_event(
  _provider_message_id text,
  _event_type text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer := 0;
  v_updated integer := 0;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;
  if _provider_message_id is null or char_length(_provider_message_id) > 200 then
    raise exception 'A provider message identifier is required.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delayed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
    when 'email.failed' then 'failed'
    when 'email.suppressed' then 'failed'
    else null
  end;
  if v_status is null then
    raise exception 'The provider event type is not supported.'
      using errcode = '22023';
  end if;

  update public.notification_email_outbox
  set delivery_status = v_status,
      delivered_at = case when v_status = 'delivered' then now() else delivered_at end,
      bounced_at = case when v_status in ('bounced','complained') then now() else bounced_at end,
      last_provider_event = _event_type,
      event_received_at = now()
  where provider_message_id = _provider_message_id;
  get diagnostics v_rows = row_count;
  v_updated := v_updated + v_rows;

  update public.direct_application_email_outbox
  set delivery_status = v_status,
      delivered_at = case when v_status = 'delivered' then now() else delivered_at end,
      bounced_at = case when v_status in ('bounced','complained') then now() else bounced_at end,
      last_provider_event = _event_type,
      event_received_at = now()
  where provider_message_id = _provider_message_id;
  get diagnostics v_rows = row_count;
  v_updated := v_updated + v_rows;

  return v_updated;
end;
$function$;

-- Rebuild the candidate's application list with CV and real employer-delivery
-- status. The function has no dependent view or other function.
drop function if exists public.list_my_applications();
create function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active') then
    raise exception 'An active authenticated account is required.'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.job_id,
    j.title,
    j.slug,
    a.status,
    a.created_at,
    a.first_viewed_at,
    a.resume_id,
    case
      when a.resume_id is null then 'resume_missing'
      when j.admin_published or j.admin_application_delivery then
        coalesce((
          select o.delivery_status
          from public.direct_application_email_outbox o
          where o.application_id = a.id
          order by o.created_at desc
          limit 1
        ), 'not_configured')
      else coalesce((
        select case
          when bool_or(o.delivery_status = 'delivered') then 'delivered'
          when bool_or(o.delivery_status = 'bounced') then 'bounced'
          when bool_or(o.delivery_status = 'complained') then 'bounced'
          when bool_or(o.delivery_status = 'provider_accepted') then 'provider_accepted'
          when bool_or(o.delivery_status = 'delayed') then 'delayed'
          when bool_or(o.delivery_status = 'failed') then 'failed'
          else 'queued'
        end
        from public.notifications n
        join public.application_events e on e.id = n.application_event_id
        join public.notification_email_outbox o on o.notification_id = n.id
        where e.application_id = a.id
          and e.event_type = 'submitted'
          and n.user_id <> a.candidate_id
      ), 'not_configured')
    end
  from public.applications a
  join public.jobs j on j.id = a.job_id
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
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

  select * into v_job from public.jobs j where j.id = v_application.job_id;
  if v_job.admin_application_delivery
     and v_job.application_contact_email is not null
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (_application_id, v_job.application_contact_email)
    on conflict (application_id, recipient_email) do nothing;
    v_queued := found;
  end if;

  return v_queued;
end;
$function$;

-- An admin-created public listing is a separate publication lane. It may
-- bypass company verification/package ownership, but it must have a confirmed
-- destination and a private CV delivery queue.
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

  select j.company_id,
         (j.admin_published or j.admin_application_delivery),
         j.admin_application_delivery,
         exists (
           select 1
           from public.company_members member
           where member.company_id = j.company_id
             and member.status = 'active'
             and member.membership_role in ('owner','recruiter')
         ),
         j.application_contact_email
    into v_company_id, v_admin_listing, v_application_delivery_configured,
         v_has_active_employer, v_recipient_email
  from public.jobs j
  join public.companies c on c.id = j.company_id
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
    jsonb_build_object('job_id', _job_id, 'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end)
  );
  return v_application_id;
end;
$function$;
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
    jsonb_build_object('job_id', _job_id, 'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end)
  );
  return v_application_id;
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
      publication_source, application_contact_email, admin_application_delivery
    ) values (
      v_company_id, v_actor, v_title, v_slug, v_summary, v_description, v_requirements,
      v_responsibilities, v_job_type, v_workplace_mode, v_district, 'pending_review',
      'platform', v_application_email, true
    ) returning id into v_job_id;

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
  if not v_job.admin_application_delivery
     or v_job.application_contact_email is null
     or v_job.application_contact_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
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



create or replace function public.finish_notification_email(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt_count integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if _error_code is not null and (
    char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$'
  ) then
    raise exception 'The notification error code is invalid.'
      using errcode = '22023';
  end if;

  if _error_code is null then
    if _provider_message_id is null or char_length(_provider_message_id) > 200 then
      raise exception 'The provider message identifier is invalid.'
        using errcode = '22023';
    end if;
    update public.notification_email_outbox
    set sent_at=now(),
        claimed_at=null,
        provider_message_id=_provider_message_id,
        delivery_status='provider_accepted',
        last_error_code=null
    where id=_outbox_id and sent_at is null;
  else
    select attempt_count into v_attempt_count
    from public.notification_email_outbox
    where id=_outbox_id and sent_at is null
    for update;
    if not found then return; end if;
    update public.notification_email_outbox
    set claimed_at=null,
        next_attempt_at=now()+make_interval(
          secs => least(3600,30*(2^least(v_attempt_count,7))::integer)
        ),
        last_error_code=_error_code,
        delivery_status=case when v_attempt_count>=10 then 'failed' else 'queued' end
    where id=_outbox_id and sent_at is null;
  end if;
end;
$function$;



-- A new server-side employer route is deliberately separate from company
-- account membership. The direct email exists only for platform-admin-owned
-- listings and only because the administrator explicitly entered a recipient.








-- Delivery e-mail is not a public contact field. Hide it on manual listings;
-- the candidate uses the apply form, and only the Edge Function sends to it.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_contact_email',
      case when v_can_view_employer_contacts then j.application_contact_email else null end,$old_detail$;
  v_new := $new_detail$'application_contact_email',
      case when v_can_view_employer_contacts
                 and not (j.admin_published or j.admin_application_delivery)
           then j.application_contact_email else null end,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact projection was not found in get_public_job_details.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_columns$      j.application_contact_email,
      j.application_url,$old_search_columns$;
  v_new := $new_search_columns$      j.application_contact_email,
      j.admin_published,
      j.admin_application_delivery,
      j.application_url,$new_search_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact columns were not found in search_public_jobs.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_search_json$'application_contact_email',
              case when v_can_view_employer_contacts then p.application_contact_email else null end,$old_search_json$;
  v_new := $new_search_json$'application_contact_email',
              case when v_can_view_employer_contacts
                         and not (p.admin_published or p.admin_application_delivery)
                   then p.application_contact_email else null end,$new_search_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact projection was not found in search_public_jobs.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

revoke all on function public.admin_list_application_delivery_jobs(integer) from public,anon,authenticated;
grant execute on function public.admin_list_application_delivery_jobs(integer) to authenticated;
revoke all on function public.admin_update_job_application_contact(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text) to authenticated;
revoke all on function public.claim_direct_application_email_outbox(integer) from public,anon,authenticated;
grant execute on function public.claim_direct_application_email_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_email(uuid,text,text) from public,anon,authenticated;
grant execute on function public.finish_direct_application_email(uuid,text,text) to service_role;
revoke all on function public.record_application_email_delivery_event(text,text) from public,anon,authenticated;
grant execute on function public.record_application_email_delivery_event(text,text) to service_role;

revoke all on function public.attach_resume_to_application(uuid,uuid) from public,anon,authenticated;
grant execute on function public.attach_resume_to_application(uuid,uuid) to authenticated;
revoke all on function public.apply_to_job(uuid,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid) to authenticated;
revoke all on function public.admin_bulk_create_jobs(jsonb) from public,anon,authenticated;
grant execute on function public.admin_bulk_create_jobs(jsonb) to authenticated;
revoke all on function public.admin_publish_approved_job(uuid) from public,anon,authenticated;
grant execute on function public.admin_publish_approved_job(uuid) to authenticated;
revoke all on function public.list_my_applications() from public,anon,authenticated;
grant execute on function public.list_my_applications() to authenticated;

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
    jsonb_build_object('job_id', _job_id, 'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end)
  );
  return v_application_id;
end;
$function$;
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
    jsonb_build_object('job_id', _job_id, 'delivery_mode', case when v_admin_delivery then 'admin_direct_email' else 'employer_dashboard' end)
  );
  return v_application_id;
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
      publication_source, application_contact_email, admin_application_delivery
    ) values (
      v_company_id, v_actor, v_title, v_slug, v_summary, v_description, v_requirements,
      v_responsibilities, v_job_type, v_workplace_mode, v_district, 'pending_review',
      'platform', v_application_email, true
    ) returning id into v_job_id;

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
  if not v_job.admin_application_delivery
     or v_job.application_contact_email is null
     or v_job.application_contact_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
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



create or replace function public.finish_notification_email(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt_count integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if _error_code is not null and (
    char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$'
  ) then
    raise exception 'The notification error code is invalid.'
      using errcode = '22023';
  end if;

  if _error_code is null then
    if _provider_message_id is null or char_length(_provider_message_id) > 200 then
      raise exception 'The provider message identifier is invalid.'
        using errcode = '22023';
    end if;
    update public.notification_email_outbox
    set sent_at=now(),
        claimed_at=null,
        provider_message_id=_provider_message_id,
        delivery_status='provider_accepted',
        last_error_code=null
    where id=_outbox_id and sent_at is null;
  else
    select attempt_count into v_attempt_count
    from public.notification_email_outbox
    where id=_outbox_id and sent_at is null
    for update;
    if not found then return; end if;
    update public.notification_email_outbox
    set claimed_at=null,
        next_attempt_at=now()+make_interval(
          secs => least(3600,30*(2^least(v_attempt_count,7))::integer)
        ),
        last_error_code=_error_code,
        delivery_status=case when v_attempt_count>=10 then 'failed' else 'queued' end
    where id=_outbox_id and sent_at is null;
  end if;
end;
$function$;



-- A new server-side employer route is deliberately separate from company
-- account membership. The direct email exists only for platform-admin-owned
-- listings and only because the administrator explicitly entered a recipient.








-- Delivery e-mail is not a public contact field. Hide it on manual listings;
-- the candidate uses the apply form, and only the Edge Function sends to it.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_contact_email',
      case when v_can_view_employer_contacts then j.application_contact_email else null end,$old_detail$;
  v_new := $new_detail$'application_contact_email',
      case when v_can_view_employer_contacts
                 and not (j.admin_published or j.admin_application_delivery)
           then j.application_contact_email else null end,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact projection was not found in get_public_job_details.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_columns$      j.application_contact_email,
      j.application_url,$old_search_columns$;
  v_new := $new_search_columns$      j.application_contact_email,
      j.admin_published,
      j.admin_application_delivery,
      j.application_url,$new_search_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact columns were not found in search_public_jobs.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_search_json$'application_contact_email',
              case when v_can_view_employer_contacts then p.application_contact_email else null end,$old_search_json$;
  v_new := $new_search_json$'application_contact_email',
              case when v_can_view_employer_contacts
                         and not (p.admin_published or p.admin_application_delivery)
                   then p.application_contact_email else null end,$new_search_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected application contact projection was not found in search_public_jobs.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

revoke all on function public.admin_list_application_delivery_jobs(integer) from public,anon,authenticated;
grant execute on function public.admin_list_application_delivery_jobs(integer) to authenticated;
revoke all on function public.admin_update_job_application_contact(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text) to authenticated;
revoke all on function public.claim_direct_application_email_outbox(integer) from public,anon,authenticated;
grant execute on function public.claim_direct_application_email_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_email(uuid,text,text) from public,anon,authenticated;
grant execute on function public.finish_direct_application_email(uuid,text,text) to service_role;
revoke all on function public.record_application_email_delivery_event(text,text) from public,anon,authenticated;
grant execute on function public.record_application_email_delivery_event(text,text) to service_role;

revoke all on function public.attach_resume_to_application(uuid,uuid) from public,anon,authenticated;
grant execute on function public.attach_resume_to_application(uuid,uuid) to authenticated;
revoke all on function public.apply_to_job(uuid,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid) to authenticated;
revoke all on function public.admin_bulk_create_jobs(jsonb) from public,anon,authenticated;
grant execute on function public.admin_bulk_create_jobs(jsonb) to authenticated;
revoke all on function public.admin_publish_approved_job(uuid) from public,anon,authenticated;
grant execute on function public.admin_publish_approved_job(uuid) to authenticated;
revoke all on function public.list_my_applications() from public,anon,authenticated;
grant execute on function public.list_my_applications() to authenticated;
