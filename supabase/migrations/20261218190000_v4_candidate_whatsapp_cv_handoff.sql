-- Free, candidate-initiated WhatsApp CV handoff.
-- E-mail is the primary automatic channel. When an admin-managed listing has
-- no e-mail recipient, the candidate shares their own private PDF from their
-- device using the platform Web Share API / WhatsApp app. No Meta Business API
-- message is sent or charged by this flow.

-- The paid WhatsApp Business Platform lane is intentionally disabled. Keep
-- the legacy tables/functions for historical compatibility, but never claim
-- or enqueue new automated WhatsApp messages.
create or replace function public.is_whatsapp_application_delivery_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select false;
$function$;

revoke all on function public.is_whatsapp_application_delivery_enabled()
  from public, anon, authenticated, service_role;

create or replace function public.admin_set_whatsapp_application_delivery_enabled(
  _enabled boolean,
  _template_name text,
  _template_language text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not exists (
       select 1 from public.profiles profile
       where profile.id = v_actor and profile.status = 'active'
     )
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _enabled is distinct from false then
    raise exception 'Automated WhatsApp Business API delivery is disabled. Use candidate-initiated WhatsApp sharing.'
      using errcode = '22023';
  end if;

  update public.application_delivery_settings
  set whatsapp_enabled = false,
      whatsapp_template_name = null,
      whatsapp_template_language = null,
      updated_at = now()
  where singleton = true;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'application.whatsapp_business_api_disabled',
    'platform_setting',
    null,
    jsonb_build_object('enabled', false)
  );

  return false;
end;
$function$;

revoke all on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text)
  to authenticated;

update public.application_delivery_settings
set whatsapp_enabled = false,
    whatsapp_template_name = null,
    whatsapp_template_language = null,
    updated_at = now()
where singleton = true;

-- The candidate application RPC now resolves delivery destinations in this
-- order: explicitly configured private e-mail, listing application e-mail,
-- then the company's public e-mail. If none exists, a visible listing/company
-- phone enables a candidate-side WhatsApp file share after explicit consent.
-- No WhatsApp provider outbox is written.
create or replace function public.apply_to_job(
  _job_id uuid,
  _cover_letter text,
  _share_contact_email boolean,
  _resume_id uuid,
  _allow_whatsapp_delivery boolean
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
    coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(j.application_contact_email)), ''),
      nullif(lower(btrim(c.public_email)), '')
    ),
    coalesce(
      nullif(btrim(j.application_contact_phone), ''),
      nullif(btrim(c.phone), '')
    )
  into
    v_company_id,
    v_admin_listing,
    v_has_active_employer,
    v_recipient_email,
    v_phone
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

  if v_admin_delivery then
    if v_recipient_email is null and v_phone is null then
      raise exception 'This listing has no usable employer e-mail address or phone number.'
        using errcode = '22023';
    end if;
    if v_recipient_email is null and v_phone is not null
       and not _allow_whatsapp_delivery then
      raise exception 'WhatsApp consent is required because this listing has no e-mail recipient.'
        using errcode = '22023';
    end if;
  elsif not coalesce(v_has_active_employer, false) then
    raise exception 'The employer account is not ready to receive applications.'
      using errcode = '22023';
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(
      _allow_whatsapp_delivery
        and v_admin_delivery
        and v_recipient_email is null
        and v_phone is not null,
      false
    ),
    case
      when _allow_whatsapp_delivery
        and v_admin_delivery
        and v_recipient_email is null
        and v_phone is not null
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
    -- The candidate-side WhatsApp action is presented after the application is
    -- committed. Opening the share sheet never changes this status to delivered.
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
        when v_admin_delivery and v_recipient_email is not null then 'admin_direct_email'
        when v_admin_delivery and v_phone is not null then 'admin_candidate_whatsapp_handoff'
        else 'employer_dashboard'
      end
    )
  );
  return v_application_id;
end;
$function$;

-- The e-mail worker accepts the exact e-mail resolved by apply_to_job from any
-- approved source. The candidate-visible contact fields remain redacted by the
-- public job RPCs for users who are not entitled to view employer contacts.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.claim_direct_application_email_outbox(integer)'::pg_catalog.regprocedure
  );

  v_old := $old$    join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
     and recipient.recipient_email = o.recipient_email$new$;
  v_new := $new$    join public.companies company on company.id = job.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the direct e-mail worker recipient source.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and r.status in ('uploaded','parsed')$old$;
  v_new := $new$      and o.attempt_count < 10
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and lower(o.recipient_email) = lower(coalesce(
        nullif(btrim(recipient.recipient_email), ''),
        nullif(btrim(job.application_contact_email), ''),
        nullif(btrim(company.public_email), '')
      ))
      and r.status in ('uploaded','parsed')$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the direct e-mail worker recipient validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- Re-queue older CV attachments to the same e-mail destination rules.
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

  select coalesce(
    nullif(lower(btrim(recipient.recipient_email)), ''),
    nullif(lower(btrim(v_job.application_contact_email)), ''),
    nullif(lower(btrim(company.public_email)), '')
  )
    into v_email
  from public.companies company
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = v_job.id
  where company.id = v_job.company_id;

  if (v_job.admin_published or v_job.admin_application_delivery)
     and v_email is not null
     and not exists (
       select 1
       from public.company_members member
       where member.company_id = v_job.company_id
         and member.status = 'active'
         and member.membership_role in ('owner','recruiter')
     ) then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    values (_application_id, v_email)
    on conflict (application_id, recipient_email) do nothing;
    v_queued := found;
  end if;

  return v_queued;
end;
$function$;

-- Admins may optionally override the employer e-mail. Leaving it blank clears
-- the override and restores the public listing/company e-mail fallback. No
-- WhatsApp API phone destination is accepted or stored by the admin form.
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
  v_delivery_email text;
  v_job public.jobs%rowtype;
  v_company_email text;
  v_email_queued integer := 0;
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
     or (_recipient_whatsapp_phone is not null and btrim(_recipient_whatsapp_phone) <> '')
     or _whatsapp_opt_in is distinct from false
     or (
       v_email is not null
       and (
         char_length(v_email) not between 6 and 254
         or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       )
     ) then
    raise exception 'Configure a valid e-mail address only. Automated WhatsApp API delivery is disabled.'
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

  select nullif(lower(btrim(company.public_email)), '')
    into v_company_email
  from public.companies company
  where company.id = v_job.company_id;

  if v_email is null then
    delete from public.admin_job_application_recipients
    where job_id = _job_id;
  else
    insert into public.admin_job_application_recipients(
      job_id, recipient_email, recipient_whatsapp_phone,
      whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
    ) values (
      _job_id, v_email, null, null, null, v_actor
    )
    on conflict (job_id) do update
      set recipient_email = excluded.recipient_email,
          recipient_whatsapp_phone = null,
          whatsapp_opt_in_confirmed_at = null,
          whatsapp_opt_in_confirmed_by = null,
          configured_by = excluded.configured_by,
          configured_at = now();
  end if;

  v_delivery_email := coalesce(
    v_email,
    nullif(lower(btrim(v_job.application_contact_email)), ''),
    v_company_email
  );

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

  if v_delivery_email is not null then
    insert into public.direct_application_email_outbox(application_id, recipient_email)
    select a.id, v_delivery_email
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

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'job.application_delivery_configured',
    'job',
    _job_id,
    jsonb_build_object(
      'email_configured', v_delivery_email is not null,
      'private_email_override', v_email is not null,
      'existing_email_applications_queued', v_email_queued,
      'applications_without_cv', v_without_resume,
      'whatsapp_business_api_enabled', false
    )
  );

  return jsonb_build_object(
    'queued', v_email_queued,
    'whatsappQueued', 0,
    'withoutResume', v_without_resume,
    'emailConfigured', v_delivery_email is not null,
    'whatsappConfigured', false
  );
end;
$function$;

-- Public availability booleans describe only the permitted candidate workflow:
-- automatic e-mail if an address exists; candidate-side WhatsApp file sharing
-- only for admin-managed listings with no active employer account and no e-mail.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );

  v_old := $old$    'email_application_available', exists (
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
        and public.is_whatsapp_application_delivery_enabled()
    ),$old$;
  v_new := $new$    'email_application_available',
      exists (
        select 1 from public.admin_job_application_recipients recipient
        where recipient.job_id = j.id and recipient.recipient_email is not null
      )
      or (
        (j.admin_published or j.admin_application_delivery)
        and coalesce(
          nullif(lower(btrim(j.application_contact_email)), ''),
          nullif(lower(btrim(c.public_email)), '')
        ) is not null
      ),
    'whatsapp_application_available',
      (j.admin_published or j.admin_application_delivery)
      and not exists (
        select 1 from public.company_members member
        where member.company_id = j.company_id
          and member.status = 'active'
          and member.membership_role in ('owner','recruiter')
      )
      and coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      ) is not null
      and coalesce(
        nullif(lower(btrim((select recipient.recipient_email
          from public.admin_job_application_recipients recipient
          where recipient.job_id = j.id))), ''),
        nullif(lower(btrim(j.application_contact_email)), ''),
        nullif(lower(btrim(c.public_email)), '')
      ) is null,$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update public job detail delivery availability.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;
  execute v_definition;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );

  v_old := $old$            'email_application_available', exists (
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
                and public.is_whatsapp_application_delivery_enabled()
            ),$old$;
  v_new := $new$            'email_application_available',
              exists (
                select 1 from public.admin_job_application_recipients recipient
                where recipient.job_id = p.id and recipient.recipient_email is not null
              )
              or (
                (p.admin_published or p.admin_application_delivery)
                and coalesce(
                  nullif(lower(btrim(p.application_contact_email)), ''),
                  nullif(lower(btrim(p.company_public_email)), '')
                ) is not null
              ),
            'whatsapp_application_available',
              (p.admin_published or p.admin_application_delivery)
              and not exists (
                select 1 from public.company_members member
                where member.company_id = p.company_id
                  and member.status = 'active'
                  and member.membership_role in ('owner','recruiter')
              )
              and coalesce(
                nullif(btrim(p.application_contact_phone), ''),
                nullif(btrim(p.company_phone), '')
              ) is not null
              and coalesce(
                nullif(lower(btrim((select recipient.recipient_email
                  from public.admin_job_application_recipients recipient
                  where recipient.job_id = p.id))), ''),
                nullif(lower(btrim(p.application_contact_email)), ''),
                nullif(lower(btrim(p.company_public_email)), '')
              ) is null,$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update public job search delivery availability.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;
  execute v_definition;
end;
$migration$;

-- Candidate-owned application list with the phone destination only for the
-- candidate who submitted the application. This never exposes the phone in
-- public job search or to another candidate.
create or replace function public.list_my_applications_with_whatsapp_handoff()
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
  whatsapp_delivery_status text,
  whatsapp_share_phone text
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
        when a.whatsapp_delivery_consent
          and (j.admin_published or j.admin_application_delivery)
          and not exists (
            select 1 from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
          and coalesce(
            nullif(lower(btrim(recipient.recipient_email)), ''),
            nullif(lower(btrim(j.application_contact_email)), ''),
            nullif(lower(btrim(c.public_email)), '')
          ) is null
          then 'candidate_action_required'
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    ),
    case
      when a.whatsapp_delivery_consent
        and (j.admin_published or j.admin_application_delivery)
        and not exists (
          select 1 from public.company_members member
          where member.company_id = j.company_id
            and member.status = 'active'
            and member.membership_role in ('owner','recruiter')
        )
        and coalesce(
          nullif(lower(btrim(recipient.recipient_email)), ''),
          nullif(lower(btrim(j.application_contact_email)), ''),
          nullif(lower(btrim(c.public_email)), '')
        ) is null
      then coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      )
      else null
    end
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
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

revoke all on function public.list_my_applications_with_whatsapp_handoff()
  from public, anon, authenticated, service_role;
grant execute on function public.list_my_applications_with_whatsapp_handoff()
  to authenticated;
