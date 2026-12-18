-- Multi-channel application delivery for admin-managed listings.
-- E-mail and WhatsApp have independent durable queues and provider statuses.
-- WhatsApp recipients require employer opt-in and candidate consent.

alter table public.admin_job_application_recipients
  alter column recipient_email drop not null,
  add column if not exists recipient_whatsapp_phone text,
  add column if not exists whatsapp_opt_in_confirmed_at timestamptz,
  add column if not exists whatsapp_opt_in_confirmed_by uuid references auth.users(id) on delete restrict;

alter table public.admin_job_application_recipients
  drop constraint if exists admin_job_application_recipient_email_check;

alter table public.admin_job_application_recipients
  add constraint admin_job_application_recipient_channels_check
  check (
    (
      recipient_email is null
      or (
        recipient_email = lower(btrim(recipient_email))
        and char_length(recipient_email) between 6 and 254
        and recipient_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      )
    )
    and (
      recipient_whatsapp_phone is null
      or recipient_whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'
    )
    and (
      recipient_whatsapp_phone is null
      or (
        whatsapp_opt_in_confirmed_at is not null
        and whatsapp_opt_in_confirmed_by is not null
      )
    )
    and (recipient_email is not null or recipient_whatsapp_phone is not null)
  );

alter table public.applications
  add column if not exists whatsapp_delivery_consent boolean not null default false,
  add column if not exists whatsapp_delivery_consent_at timestamptz;

create table if not exists public.direct_application_whatsapp_outbox (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete restrict,
  recipient_phone text not null,
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  delivery_status text not null default 'queued',
  delivered_at timestamptz,
  read_at timestamptz,
  last_provider_event text,
  event_received_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  constraint direct_application_whatsapp_phone_check
    check (recipient_phone ~ '^\+[1-9][0-9]{7,14}$'),
  constraint direct_application_whatsapp_attempt_check
    check (attempt_count between 0 and 10),
  constraint direct_application_whatsapp_delivery_status_check
    check (delivery_status in ('queued','provider_accepted','sent','delivered','read','failed')),
  constraint direct_application_whatsapp_error_check
    check (last_error_code is null or (char_length(last_error_code) <= 80 and last_error_code ~ '^[A-Za-z0-9_-]+$')),
  constraint direct_application_whatsapp_application_phone_key
    unique (application_id, recipient_phone)
);


-- WhatsApp stays globally disabled until the Meta Business credentials and
-- the approved document template have been configured and the AAL2 admin
-- server action has verified their presence.
create table if not exists public.platform_delivery_channels (
  channel text primary key,
  enabled boolean not null default false,
  template_name text,
  template_language text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint platform_delivery_channels_channel_check
    check (channel in ('whatsapp_application')),
  constraint platform_delivery_channels_template_check
    check (
      not enabled
      or (
        template_name is not null
        and template_name ~ '^[A-Za-z0-9_]+
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
      and public.is_whatsapp_application_delivery_enabled()
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and public.is_whatsapp_application_delivery_enabled()
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ) and public.is_whatsapp_application_delivery_enabled(),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ) and public.is_whatsapp_application_delivery_enabled(),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

        and template_language is not null
        and template_language ~ '^[a-z]{2}(_[A-Z]{2})?
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

      )
    )
);

insert into public.platform_delivery_channels(channel, enabled)
values ('whatsapp_application', false)
on conflict (channel) do nothing;

alter table public.platform_delivery_channels enable row level security;
alter table public.platform_delivery_channels force row level security;
revoke all on table public.platform_delivery_channels from public, anon, authenticated, service_role;

create or replace function public.is_whatsapp_application_delivery_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select channel.enabled
    from public.platform_delivery_channels channel
    where channel.channel = 'whatsapp_application'
  ), false);
$function$;

create or replace function public.admin_set_whatsapp_application_delivery_enabled(
  _enabled boolean,
  _template_name text default null,
  _template_language text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_name text := nullif(btrim(coalesce(_template_name, '')), '');
  v_language text := nullif(btrim(coalesce(_template_language, '')), '');
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _enabled is null
     or (_enabled and (
       v_name is null
       or v_name !~ '^[A-Za-z0-9_]+
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

       or v_language is null
       or v_language !~ '^[a-z]{2}(_[A-Z]{2})?
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

     )) then
    raise exception 'An approved WhatsApp document template is required.'
      using errcode = '22023';
  end if;

  insert into public.platform_delivery_channels(
    channel, enabled, template_name, template_language, updated_by, updated_at
  ) values (
    'whatsapp_application',
    _enabled,
    case when _enabled then v_name else null end,
    case when _enabled then v_language else null end,
    v_actor,
    now()
  )
  on conflict (channel) do update
    set enabled = excluded.enabled,
        template_name = excluded.template_name,
        template_language = excluded.template_language,
        updated_by = excluded.updated_by,
        updated_at = now();

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'platform.whatsapp_application_channel_configured',
    'platform_delivery_channel',
    null,
    jsonb_build_object('enabled', _enabled)
  );

  return _enabled;
end;
$function$;

revoke all on function public.is_whatsapp_application_delivery_enabled() from public, anon, authenticated;
grant execute on function public.is_whatsapp_application_delivery_enabled() to anon, authenticated, service_role;
revoke all on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text) from public, anon, authenticated;
grant execute on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text) to authenticated;

create index if not exists direct_application_whatsapp_outbox_pending_idx
  on public.direct_application_whatsapp_outbox(next_attempt_at, created_at)
  where sent_at is null and attempt_count < 10;

alter table public.direct_application_whatsapp_outbox enable row level security;
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
      and public.is_whatsapp_application_delivery_enabled()
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and public.is_whatsapp_application_delivery_enabled()
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ) and public.is_whatsapp_application_delivery_enabled(),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ) and public.is_whatsapp_application_delivery_enabled(),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

        and template_language is not null
        and template_language ~ '^[a-z]{2}(_[A-Z]{2})?
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

      )
    )
);

insert into public.platform_delivery_channels(channel, enabled)
values ('whatsapp_application', false)
on conflict (channel) do nothing;

alter table public.platform_delivery_channels enable row level security;
alter table public.platform_delivery_channels force row level security;
revoke all on table public.platform_delivery_channels from public, anon, authenticated, service_role;

create or replace function public.is_whatsapp_application_delivery_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select channel.enabled
    from public.platform_delivery_channels channel
    where channel.channel = 'whatsapp_application'
  ), false);
$function$;

create or replace function public.admin_set_whatsapp_application_delivery_enabled(
  _enabled boolean,
  _template_name text default null,
  _template_language text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_name text := nullif(btrim(coalesce(_template_name, '')), '');
  v_language text := nullif(btrim(coalesce(_template_language, '')), '');
begin
  if v_actor is null
     or not exists(select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _enabled is null
     or (_enabled and (
       v_name is null
       or v_name !~ '^[A-Za-z0-9_]+
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

       or v_language is null
       or v_language !~ '^[a-z]{2}(_[A-Z]{2})?
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;

     )) then
    raise exception 'An approved WhatsApp document template is required.'
      using errcode = '22023';
  end if;

  insert into public.platform_delivery_channels(
    channel, enabled, template_name, template_language, updated_by, updated_at
  ) values (
    'whatsapp_application',
    _enabled,
    case when _enabled then v_name else null end,
    case when _enabled then v_language else null end,
    v_actor,
    now()
  )
  on conflict (channel) do update
    set enabled = excluded.enabled,
        template_name = excluded.template_name,
        template_language = excluded.template_language,
        updated_by = excluded.updated_by,
        updated_at = now();

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'platform.whatsapp_application_channel_configured',
    'platform_delivery_channel',
    null,
    jsonb_build_object('enabled', _enabled)
  );

  return _enabled;
end;
$function$;

revoke all on function public.is_whatsapp_application_delivery_enabled() from public, anon, authenticated;
grant execute on function public.is_whatsapp_application_delivery_enabled() to anon, authenticated, service_role;
revoke all on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text) from public, anon, authenticated;
grant execute on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text) to authenticated;

create index if not exists direct_application_whatsapp_outbox_pending_idx
  on public.direct_application_whatsapp_outbox(next_attempt_at, created_at)
  where sent_at is null and attempt_count < 10;

alter table public.direct_application_whatsapp_outbox enable row level security;
alter table public.direct_application_whatsapp_outbox force row level security;
revoke all on table public.direct_application_whatsapp_outbox from public, anon, authenticated;
grant select, insert, update on table public.direct_application_whatsapp_outbox to service_role;

-- Allow the admin queue to expose private delivery destinations only through
-- the existing MFA/AAL2-gated RPC, never through direct table reads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_list_application_delivery_jobs(integer)'::pg_catalog.regprocedure
  );

  v_old := $old_columns$recipient.recipient_email as application_contact_email,
      j.created_at,
      c.name as company_name,$old_columns$;
  v_new := $new_columns$recipient.recipient_email as application_contact_email,
      recipient.recipient_whatsapp_phone as application_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ) as listing_contact_phone,
      j.created_at,
      c.name as company_name,$new_columns$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue recipient projection.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_counts$      ))::integer as delivered_count
    from public.jobs j$old_counts$;
  v_new := $new_counts$      ))::integer as delivered_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('provider_accepted','sent','delivered','read')
      ))::integer as whatsapp_provider_accepted_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('queued','provider_accepted','sent')
      ))::integer as whatsapp_pending_count,
      count(a.id) filter(where exists (
        select 1
        from public.direct_application_whatsapp_outbox wa
        where wa.application_id = a.id
          and wa.recipient_phone = recipient.recipient_whatsapp_phone
          and wa.delivery_status in ('delivered','read')
      ))::integer as whatsapp_delivered_count
    from public.jobs j$new_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue WhatsApp counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_group$      j.admin_application_delivery, recipient.recipient_email, j.created_at, c.name$old_group$;
  v_new := $new_group$      j.admin_application_delivery, recipient.recipient_email,
      recipient.recipient_whatsapp_phone,
      coalesce(
        nullif(pg_catalog.btrim(j.application_contact_phone), ''),
        nullif(pg_catalog.btrim(c.phone), '')
      ),
      j.created_at, c.name$new_group$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue grouping.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json$            'application_contact_email', page.application_contact_email,
            'application_count', page.application_count,$old_json$;
  v_new := $new_json$            'application_contact_email', page.application_contact_email,
            'application_whatsapp_phone', page.application_whatsapp_phone,
            'listing_contact_phone', page.listing_contact_phone,
            'application_count', page.application_count,$new_json$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON recipients.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_json_counts$            'delivered_count', page.delivered_count
          )$old_json_counts$;
  v_new := $new_json_counts$            'delivered_count', page.delivered_count,
            'whatsapp_provider_accepted_count', page.whatsapp_provider_accepted_count,
            'whatsapp_pending_count', page.whatsapp_pending_count,
            'whatsapp_delivered_count', page.whatsapp_delivered_count
          )$new_json_counts$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the admin delivery queue JSON status counts.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Admin bulk creation may omit e-mail; an administrator can configure an
-- explicitly opted-in WhatsApp destination later before publishing the job.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure
  );

  v_old := $old_email$    v_application_email := lower(btrim(coalesce(v_item ->> 'applicationContactEmail','')));$old_email$;
  v_new := $new_email$    v_application_email := nullif(lower(btrim(coalesce(v_item ->> 'applicationContactEmail',''))), '');$new_email$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make the bulk job e-mail field optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_validation$       or char_length(v_application_email) not between 6 and 254
       or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then$old_validation$;
  v_new := $new_validation$       or (
         v_application_email is not null
         and (
           char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
         )
       ) then$new_validation$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update optional bulk job e-mail validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old_insert$    insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
    values (v_job_id, v_application_email, v_actor);$old_insert$;
  v_new := $new_insert$    if v_application_email is not null then
      insert into public.admin_job_application_recipients(job_id, recipient_email, configured_by)
      values (v_job_id, v_application_email, v_actor);
    end if;$new_insert$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not make bulk job recipient creation optional.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

drop function if exists public.admin_update_job_application_contact(uuid,text);

create or replace function public.admin_update_job_application_contact(
  _job_id uuid,
  _recipient_email text default null,
  _recipient_whatsapp_phone text default null,
  _whatsapp_opt_in boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(_recipient_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(_recipient_whatsapp_phone, '')), '');
  v_job public.jobs%rowtype;
  v_email_queued integer := 0;
  v_whatsapp_queued integer := 0;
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
     or (
       v_email is null
       and v_phone is null
     )
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     )
     or (
       v_phone is not null
       and (
         v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or _whatsapp_opt_in is distinct from true
       )
     ) then
    raise exception 'Configure a valid e-mail and/or an E.164 WhatsApp number with employer opt-in.'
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

  insert into public.admin_job_application_recipients(
    job_id, recipient_email, recipient_whatsapp_phone,
    whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
  ) values (
    _job_id, v_email, v_phone,
    case when v_phone is not null then now() else null end,
    case when v_phone is not null then v_actor else null end,
    v_actor
  )
  on conflict (job_id) do update
    set recipient_email = excluded.recipient_email,
        recipient_whatsapp_phone = excluded.recipient_whatsapp_phone,
        whatsapp_opt_in_confirmed_at = excluded.whatsapp_opt_in_confirmed_at,
        whatsapp_opt_in_confirmed_by = excluded.whatsapp_opt_in_confirmed_by,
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

  if v_email is not null then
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
    get diagnostics v_email_queued = row_count;
  end if;

  if v_phone is not null then
    insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
    select a.id, v_phone
    from public.applications a
    join public.resumes r on r.id = a.resume_id
    where a.job_id = _job_id
      and a.status in ('submitted','reviewing','shortlisted')
      and a.created_at >= now() - interval '180 days'
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
    on conflict (application_id, recipient_phone) do nothing;
    get diagnostics v_whatsapp_queued = row_count;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_email is not null,
      'whatsapp_configured', v_phone is not null,
      'existing_email_applications_queued', v_email_queued,
      'existing_whatsapp_applications_queued', v_whatsapp_queued,
      'applications_without_cv', v_without_resume
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', v_whatsapp_queued,
    'withoutResume', v_without_resume,
    'emailConfigured', v_email is not null,
    'whatsappConfigured', v_phone is not null
  );
end;
$function$;

-- The candidate chooses whether the CV may additionally be sent through
-- WhatsApp. E-mail is still delivered independently whenever configured.
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

-- Remove legacy CV-less application wrappers so every candidate application
-- must use the CV-backed, consent-aware entry point.
drop function if exists public.apply_to_job(uuid, text);
drop function if exists public.apply_to_job(uuid, text, boolean);
drop function if exists public.apply_to_job(uuid, text, boolean, uuid);

create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid default null,
  _allow_whatsapp_delivery boolean default false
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
  v_recipient_email text;
  v_candidate_email text;
  v_phone text;
  v_member record;
  v_resume_candidate_id uuid;
  v_resume_status text;
  v_admin_listing boolean;
  v_admin_delivery boolean;
  v_has_active_employer boolean;
  v_whatsapp_opted_in boolean;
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
     or _share_contact_email is null
     or _allow_whatsapp_delivery is null then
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
    exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    ),
    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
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

  if v_admin_delivery then
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null and v_whatsapp_opted_in
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing only accepts applications through WhatsApp.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(_allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in, false),
    case
      when _allow_whatsapp_delivery and v_admin_delivery and v_phone is not null and v_whatsapp_opted_in
      then now()
      else null
    end
  )
  returning id into v_application_id;

  if _share_contact_email then
    select u.email into v_candidate_email
    from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null;
    if v_candidate_email is null then
      raise exception 'A verified e-mail address is required to share contact details.'
        using errcode = '22023';
    end if;
    insert into public.application_contact_shares(application_id, candidate_id, email)
    values (v_application_id, v_actor, v_candidate_email);
  end if;

  insert into public.application_events(application_id, event_type, actor_id, to_status)
  values (v_application_id, 'submitted', v_actor, 'submitted')
  returning id into v_event_id;

  perform public.enqueue_application_notification(v_actor, v_event_id);

  if v_admin_delivery then
    if v_recipient_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (v_application_id, v_recipient_email);
    end if;

    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;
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
      'delivery_mode',
      case
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery and v_phone is not null
          then 'admin_email_and_whatsapp'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery and _allow_whatsapp_delivery and v_phone is not null then 'admin_whatsapp'
        else 'employer_dashboard'
      end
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
  v_email text;
  v_phone text;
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

  select recipient.recipient_email, recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.admin_job_application_recipients recipient
  where recipient.job_id = v_job.id;

  if v_job.admin_application_delivery
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    if v_email is not null then
      insert into public.direct_application_email_outbox(application_id, recipient_email)
      values (_application_id, v_email)
      on conflict (application_id, recipient_email) do nothing;
      v_queued := v_queued or found;
    end if;

    if v_phone is not null and v_application.whatsapp_delivery_consent then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (_application_id, v_phone)
      on conflict (application_id, recipient_phone) do nothing;
      v_queued := v_queued or found;
    end if;
  end if;

  return v_queued;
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
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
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

create or replace function public.claim_direct_application_whatsapp_outbox(_batch_size integer default 10)
returns table(
  outbox_id uuid,
  application_id uuid,
  recipient_phone text,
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
    raise exception 'The direct WhatsApp batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select o.id
    from public.direct_application_whatsapp_outbox o
    join public.applications a on a.id = o.application_id
    join public.jobs job on job.id = a.job_id
    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_whatsapp_phone = o.recipient_phone
     and recipient.whatsapp_opt_in_confirmed_at is not null
     and recipient.whatsapp_opt_in_confirmed_by is not null
    join public.resumes r on r.id = a.resume_id
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and a.whatsapp_delivery_consent = true
      and r.status in ('uploaded','parsed')
      and r.mime_type = 'application/pdf'
      and r.file_size_bytes between 1 and 26214400
      and (job.admin_published or job.admin_application_delivery)
      and not exists (
        select 1
        from public.company_members member
        where member.company_id = job.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
    order by o.created_at, o.id
    limit _batch_size
    for update of o skip locked
  ),
  claimed as (
    update public.direct_application_whatsapp_outbox o
    set claimed_at = now(),
        attempt_count = o.attempt_count + 1
    from selected
    where o.id = selected.id
    returning o.id, o.application_id, o.recipient_phone
  )
  select
    claimed.id,
    claimed.application_id,
    claimed.recipient_phone,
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

create or replace function public.finish_direct_application_whatsapp(
  _outbox_id uuid,
  _provider_message_id text,
  _error_code text default null
)
returns boolean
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

  if _outbox_id is null
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_error_code is not null and (char_length(_error_code) > 80 or _error_code !~ '^[A-Za-z0-9_-]+$')) then
    raise exception 'The WhatsApp delivery result is invalid.'
      using errcode = '22023';
  end if;

  update public.direct_application_whatsapp_outbox
  set claimed_at = null,
      sent_at = case when _provider_message_id is not null then now() else sent_at end,
      provider_message_id = coalesce(_provider_message_id, provider_message_id),
      delivery_status = case
        when delivery_status in ('sent','delivered','read') then delivery_status
        when _provider_message_id is not null then 'provider_accepted'
        when attempt_count >= 10 then 'failed'
        else 'queued'
      end,
      next_attempt_at = case
        when _provider_message_id is not null or attempt_count >= 10 then next_attempt_at
        else now() + make_interval(secs => least(3600, (30 * power(2, least(attempt_count, 7)))::integer))
      end,
      last_error_code = _error_code
  where id = _outbox_id
  returning attempt_count into v_attempt_count;

  return found;
end;
$function$;

drop function if exists public.record_application_whatsapp_delivery_event(text,text);

create or replace function public.record_application_whatsapp_delivery_event(
  _provider_message_id text,
  _event_type text,
  _outbox_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_rows integer;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'The notification worker role is required.'
      using errcode = '42501';
  end if;

  if (_provider_message_id is null and _outbox_id is null)
     or (_provider_message_id is not null and char_length(_provider_message_id) > 128)
     or (_event_type not in ('sent','delivered','read','failed')) then
    raise exception 'The WhatsApp provider event is invalid.'
      using errcode = '22023';
  end if;

  v_status := case _event_type
    when 'sent' then 'sent'
    when 'delivered' then 'delivered'
    when 'read' then 'read'
    else 'failed'
  end;

  update public.direct_application_whatsapp_outbox
  set provider_message_id = coalesce(_provider_message_id, provider_message_id),
      sent_at = coalesce(sent_at, now()),
      claimed_at = null,
      delivery_status = case
        when delivery_status = 'read' then 'read'
        when delivery_status = 'delivered' and v_status in ('sent','failed') then 'delivered'
        when delivery_status = 'sent' and v_status = 'failed' then 'sent'
        else v_status
      end,
      delivered_at = case when v_status in ('delivered','read') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status = 'read' then coalesce(read_at, now()) else read_at end,
      last_provider_event = _event_type,
      event_received_at = now(),
      last_error_code = case when v_status = 'failed' then 'provider_failed' else null end
  where (_provider_message_id is not null and provider_message_id = _provider_message_id)
     or (_outbox_id is not null and id = _outbox_id);

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

-- Replace the legacy apply function with a consent-aware five-argument form.
drop function if exists public.list_my_applications();

create or replace function public.list_my_applications()
returns table(
  application_id uuid,
  job_id uuid,
  job_title text,
  job_slug text,
  application_status text,
  submitted_at timestamptz,
  first_viewed_at timestamptz,
  resume_id uuid,
  employer_delivery_status text,
  whatsapp_delivery_status text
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
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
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
    coalesce(email.delivery_status,
      case when a.resume_id is null then 'resume_missing' else 'not_configured' end
    ),
    coalesce(whatsapp.delivery_status,
      case
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join lateral (
    select o.delivery_status
    from public.direct_application_email_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) email on true
  left join lateral (
    select o.delivery_status
    from public.direct_application_whatsapp_outbox o
    where o.application_id = a.id
    order by o.created_at desc, o.id desc
    limit 1
  ) whatsapp on true
  where a.candidate_id = v_actor
  order by a.created_at desc
  limit 100;
end;
$function$;

-- Public job details expose only a boolean; the private WhatsApp number never
-- leaves the admin RPC and worker.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'published_at', j.published_at,$old_detail$;
  v_new := $new_detail$'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),
    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
    ),
    'published_at', j.published_at,$new_detail$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job detail.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,$old_search$;
  v_new := $new_search$'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),
            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
            ),
            'published_at', p.published_at,$new_search$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose WhatsApp availability in public job search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.admin_update_job_application_contact(uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_update_job_application_contact(uuid,text,text,boolean) to authenticated;

revoke all on function public.apply_to_job(uuid,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid,text,boolean,uuid,boolean) to authenticated;

revoke all on function public.claim_direct_application_whatsapp_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_direct_application_whatsapp_outbox(integer) to service_role;
revoke all on function public.finish_direct_application_whatsapp(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_direct_application_whatsapp(uuid,text,text) to service_role;
revoke all on function public.record_application_whatsapp_delivery_event(text,text,uuid) from public, anon, authenticated;
grant execute on function public.record_application_whatsapp_delivery_event(text,text,uuid) to service_role;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;
