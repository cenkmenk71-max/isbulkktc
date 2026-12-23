-- Public employer contacts are the default application destination for admin-managed listings.
-- E-mail wins. If no e-mail exists, the candidate completes a normal WhatsApp handoff
-- from their own device. The regular candidate flow never enables the paid Business API;
-- the legacy, separately opted-in private-recipient provider lane remains compatibility-only.

create or replace function public.is_public_whatsapp_handoff_phone_valid(_phone text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  with normalized as (
    select nullif(btrim(coalesce(_phone, '')), '') as raw_phone,
      pg_catalog.regexp_replace(coalesce(_phone, ''), '[^0-9]', '', 'g') as digits
  )
  select case
    when raw_phone is null then false
    when pg_catalog.left(raw_phone, 1) = '+'
      then digits ~ '^[1-9][0-9]{7,14}$'
        and digits !~ '^[1-9][0-9]{0,2}0{7,}
    when digits ~ '^00[1-9][0-9]{7,14}$'
      then pg_catalog.substr(digits, 3) !~ '^[1-9][0-9]{0,2}0{7,}
    when digits ~ '^0[0-9]{10}$'
      then pg_catalog.substr(digits, 2) !~ '^0+$'
    when digits ~ '^[1-9][0-9]{9}$'
      then digits !~ '^[1-9]0+$'
    when digits ~ '^90[0-9]{10}$'
      then pg_catalog.substr(digits, 3) !~ '^0+$'
    else false
  end
  from normalized;
$function$;

revoke all on function public.is_public_whatsapp_handoff_phone_valid(text)
  from public, anon, authenticated, service_role;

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
  v_public_phone text;
  v_private_whatsapp_phone text;
  v_whatsapp_opted_in boolean;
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
    ),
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
    v_public_phone,
    v_private_whatsapp_phone,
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

  -- Admin-managed listings first use an explicitly verified private HR email,
  -- then the application email published on the job, then the company's
  -- public profile email. If no email exists, the candidate can hand off the
  -- PDF through regular WhatsApp using the public listing/company phone.
  -- A private Meta recipient is never treated as a public phone destination.
  if v_admin_delivery then
    if v_recipient_email is not null and (
      char_length(v_recipient_email) not between 6 and 254
      or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ) then
      raise exception 'The employer application e-mail address is invalid.'
        using errcode = '22023';
    end if;

    if not public.is_public_whatsapp_handoff_phone_valid(v_public_phone) then
      v_public_phone := null;
    end if;

    if v_recipient_email is null
       and v_public_phone is null
       and not (
         _allow_whatsapp_delivery
         and v_private_whatsapp_phone is not null
         and v_whatsapp_opted_in
         and public.is_whatsapp_application_delivery_enabled()
       ) then
      raise exception 'A delivery destination must be configured: a public e-mail address or telephone number.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(
      _allow_whatsapp_delivery and v_admin_delivery
      and v_private_whatsapp_phone is not null
      and v_whatsapp_opted_in
      and public.is_whatsapp_application_delivery_enabled(),
      false
    ),
    case
      when _allow_whatsapp_delivery and v_admin_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled()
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

    -- Keep the legacy Business Platform lane for already-approved private
    -- recipients only. The production candidate action always passes false;
    -- the normal handoff is a candidate-side wa.me link and incurs no API fee.
    if _allow_whatsapp_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_private_whatsapp_phone);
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
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery
          and v_private_whatsapp_phone is not null then 'admin_email_and_legacy_whatsapp_api'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery then 'candidate_whatsapp_handoff'
        else 'employer_dashboard'
      end
    )
  );

  return v_application_id;
end;
$function$;

-- The four-argument compatibility wrapper is intentionally retained for older
-- Vercel instances; it delegates with WhatsApp API consent disabled.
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
as $compat$
begin
  return public.apply_to_job(
    _job_id,
    _cover_letter,
    _share_contact_email,
    _resume_id,
    false
  );
end;
$compat$;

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

  select
    coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(v_job.application_contact_email)), ''),
      nullif(lower(btrim(company.public_email)), '')
    ),
    recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.companies company
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = v_job.id
  where company.id = v_job.company_id;

  if (v_job.admin_published or v_job.admin_application_delivery)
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

    if v_phone is not null
       and v_application.whatsapp_delivery_consent
       and public.is_whatsapp_application_delivery_enabled() then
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
    join public.companies company on company.id = job.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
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
      and lower(btrim(o.recipient_email)) = coalesce(
        nullif(lower(btrim(recipient.recipient_email)), ''),
        nullif(lower(btrim(job.application_contact_email)), ''),
        nullif(lower(btrim(company.public_email)), '')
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
        when (j.admin_published or j.admin_application_delivery)
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
          and coalesce(
            nullif(lower(btrim(recipient.recipient_email)), ''),
            nullif(lower(btrim(j.application_contact_email)), ''),
            nullif(lower(btrim(c.public_email)), '')
          ) is null
          and public.is_public_whatsapp_handoff_phone_valid(
            coalesce(
              nullif(btrim(j.application_contact_phone), ''),
              nullif(btrim(c.phone), '')
            )
          )
          then case when a.resume_id is null then 'resume_missing' else 'candidate_action_required' end
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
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

create or replace function public.list_my_application_whatsapp_handoffs()
returns table(application_id uuid, phone text)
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
       select 1
       from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not exists (
       select 1
       from public.candidate_profiles cp
       where cp.user_id = v_actor
     )
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    coalesce(
      nullif(btrim(j.application_contact_phone), ''),
      nullif(btrim(c.phone), '')
    )::text
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where a.candidate_id = v_actor
    and a.resume_id is not null
    and a.status in ('submitted','reviewing','shortlisted')
    and (j.admin_published or j.admin_application_delivery)
    and not exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    )
    and coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(j.application_contact_email)), ''),
      nullif(lower(btrim(c.public_email)), '')
    ) is null
    and public.is_public_whatsapp_handoff_phone_valid(
      coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      )
    )
    and not exists (
      select 1
      from public.direct_application_email_outbox email
      where email.application_id = a.id
    )
    and not exists (
      select 1
      from public.direct_application_whatsapp_outbox whatsapp
      where whatsapp.application_id = a.id
    )
  order by a.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.list_my_application_whatsapp_handoffs()
  from public, anon, authenticated, service_role;
grant execute on function public.list_my_application_whatsapp_handoffs()
  to authenticated;


-- Admin publication must accept the same free public-contact routes as the
-- candidate application action. A public phone is sufficient without the
-- paid WhatsApp Business/API provider.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure
  );
  v_old := $old_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_whatsapp_phone is not null
         and recipient.whatsapp_opt_in_confirmed_at is not null
         and recipient.whatsapp_opt_in_confirmed_by is not null
         and public.is_whatsapp_application_delivery_enabled()
     ) then
    raise exception 'A valid e-mail or enabled, opted-in WhatsApp destination is required before admin publication.'
      using errcode = '22023';
  end if;$old_publication_gate$;
  v_new := $new_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and coalesce(
           nullif(lower(btrim(job.application_contact_email)), ''),
           nullif(lower(btrim(company.public_email)), '')
         ) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and public.is_public_whatsapp_handoff_phone_valid(
           coalesce(
             nullif(btrim(job.application_contact_phone), ''),
             nullif(btrim(company.phone), '')
           )
         )
     ) then
    raise exception 'A public application e-mail or valid public telephone number is required before admin publication.'
      using errcode = '22023';
  end if;$new_publication_gate$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update the admin publication delivery requirement.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

-- Public availability is consistent with the candidate-side phone normalizer.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_phone$and coalesce(j.application_contact_phone, c.phone) is not null$old_phone$;
  v_new := $new_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(j.application_contact_phone), ''),
          nullif(btrim(c.phone), '')
        )
      )$new_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job detail WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_phone$and coalesce(p.application_contact_phone, p.company_phone) is not null$old_search_phone$;
  v_new := $new_search_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(p.application_contact_phone), ''),
          nullif(btrim(p.company_phone), '')
        )
      )$new_search_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job search WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

    when digits ~ '^00[1-9][0-9]{7,14}$'
      then pg_catalog.substr(digits, 3) !~ '^[1-9]0+$'
    when digits ~ '^0[0-9]{10}$'
      then pg_catalog.substr(digits, 2) !~ '^0+$'
    when digits ~ '^[1-9][0-9]{9}$'
      then digits !~ '^[1-9]0+$'
    when digits ~ '^90[0-9]{10}$'
      then pg_catalog.substr(digits, 3) !~ '^0+$'
    else false
  end
  from normalized;
$function$;

revoke all on function public.is_public_whatsapp_handoff_phone_valid(text)
  from public, anon, authenticated, service_role;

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
  v_public_phone text;
  v_private_whatsapp_phone text;
  v_whatsapp_opted_in boolean;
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
    ),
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
    v_public_phone,
    v_private_whatsapp_phone,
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

  -- Admin-managed listings first use an explicitly verified private HR email,
  -- then the application email published on the job, then the company's
  -- public profile email. If no email exists, the candidate can hand off the
  -- PDF through regular WhatsApp using the public listing/company phone.
  -- A private Meta recipient is never treated as a public phone destination.
  if v_admin_delivery then
    if v_recipient_email is not null and (
      char_length(v_recipient_email) not between 6 and 254
      or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ) then
      raise exception 'The employer application e-mail address is invalid.'
        using errcode = '22023';
    end if;

    if not public.is_public_whatsapp_handoff_phone_valid(v_public_phone) then
      v_public_phone := null;
    end if;

    if v_recipient_email is null
       and v_public_phone is null
       and not (
         _allow_whatsapp_delivery
         and v_private_whatsapp_phone is not null
         and v_whatsapp_opted_in
         and public.is_whatsapp_application_delivery_enabled()
       ) then
      raise exception 'A delivery destination must be configured: a public e-mail address or telephone number.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(
      _allow_whatsapp_delivery and v_admin_delivery
      and v_private_whatsapp_phone is not null
      and v_whatsapp_opted_in
      and public.is_whatsapp_application_delivery_enabled(),
      false
    ),
    case
      when _allow_whatsapp_delivery and v_admin_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled()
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

    -- Keep the legacy Business Platform lane for already-approved private
    -- recipients only. The production candidate action always passes false;
    -- the normal handoff is a candidate-side wa.me link and incurs no API fee.
    if _allow_whatsapp_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_private_whatsapp_phone);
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
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery
          and v_private_whatsapp_phone is not null then 'admin_email_and_legacy_whatsapp_api'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery then 'candidate_whatsapp_handoff'
        else 'employer_dashboard'
      end
    )
  );

  return v_application_id;
end;
$function$;

-- The four-argument compatibility wrapper is intentionally retained for older
-- Vercel instances; it delegates with WhatsApp API consent disabled.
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
as $compat$
begin
  return public.apply_to_job(
    _job_id,
    _cover_letter,
    _share_contact_email,
    _resume_id,
    false
  );
end;
$compat$;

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

  select
    coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(v_job.application_contact_email)), ''),
      nullif(lower(btrim(company.public_email)), '')
    ),
    recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.companies company
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = v_job.id
  where company.id = v_job.company_id;

  if (v_job.admin_published or v_job.admin_application_delivery)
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

    if v_phone is not null
       and v_application.whatsapp_delivery_consent
       and public.is_whatsapp_application_delivery_enabled() then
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
    join public.companies company on company.id = job.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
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
      and lower(btrim(o.recipient_email)) = coalesce(
        nullif(lower(btrim(recipient.recipient_email)), ''),
        nullif(lower(btrim(job.application_contact_email)), ''),
        nullif(lower(btrim(company.public_email)), '')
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
        when (j.admin_published or j.admin_application_delivery)
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
          and coalesce(
            nullif(lower(btrim(recipient.recipient_email)), ''),
            nullif(lower(btrim(j.application_contact_email)), ''),
            nullif(lower(btrim(c.public_email)), '')
          ) is null
          and public.is_public_whatsapp_handoff_phone_valid(
            coalesce(
              nullif(btrim(j.application_contact_phone), ''),
              nullif(btrim(c.phone), '')
            )
          )
          then case when a.resume_id is null then 'resume_missing' else 'candidate_action_required' end
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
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

create or replace function public.list_my_application_whatsapp_handoffs()
returns table(application_id uuid, phone text)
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
       select 1
       from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not exists (
       select 1
       from public.candidate_profiles cp
       where cp.user_id = v_actor
     )
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    coalesce(
      nullif(btrim(j.application_contact_phone), ''),
      nullif(btrim(c.phone), '')
    )::text
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where a.candidate_id = v_actor
    and a.resume_id is not null
    and a.status in ('submitted','reviewing','shortlisted')
    and (j.admin_published or j.admin_application_delivery)
    and not exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    )
    and coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(j.application_contact_email)), ''),
      nullif(lower(btrim(c.public_email)), '')
    ) is null
    and public.is_public_whatsapp_handoff_phone_valid(
      coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      )
    )
    and not exists (
      select 1
      from public.direct_application_email_outbox email
      where email.application_id = a.id
    )
    and not exists (
      select 1
      from public.direct_application_whatsapp_outbox whatsapp
      where whatsapp.application_id = a.id
    )
  order by a.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.list_my_application_whatsapp_handoffs()
  from public, anon, authenticated, service_role;
grant execute on function public.list_my_application_whatsapp_handoffs()
  to authenticated;


-- Admin publication must accept the same free public-contact routes as the
-- candidate application action. A public phone is sufficient without the
-- paid WhatsApp Business/API provider.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure
  );
  v_old := $old_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_whatsapp_phone is not null
         and recipient.whatsapp_opt_in_confirmed_at is not null
         and recipient.whatsapp_opt_in_confirmed_by is not null
         and public.is_whatsapp_application_delivery_enabled()
     ) then
    raise exception 'A valid e-mail or enabled, opted-in WhatsApp destination is required before admin publication.'
      using errcode = '22023';
  end if;$old_publication_gate$;
  v_new := $new_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and coalesce(
           nullif(lower(btrim(job.application_contact_email)), ''),
           nullif(lower(btrim(company.public_email)), '')
         ) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and public.is_public_whatsapp_handoff_phone_valid(
           coalesce(
             nullif(btrim(job.application_contact_phone), ''),
             nullif(btrim(company.phone), '')
           )
         )
     ) then
    raise exception 'A public application e-mail or valid public telephone number is required before admin publication.'
      using errcode = '22023';
  end if;$new_publication_gate$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update the admin publication delivery requirement.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

-- Public availability is consistent with the candidate-side phone normalizer.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_phone$and coalesce(j.application_contact_phone, c.phone) is not null$old_phone$;
  v_new := $new_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(j.application_contact_phone), ''),
          nullif(btrim(c.phone), '')
        )
      )$new_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job detail WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_phone$and coalesce(p.application_contact_phone, p.company_phone) is not null$old_search_phone$;
  v_new := $new_search_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(p.application_contact_phone), ''),
          nullif(btrim(p.company_phone), '')
        )
      )$new_search_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job search WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

    when digits ~ '^0[0-9]{10}$'
      then pg_catalog.substr(digits, 2) !~ '^0+$'
    when digits ~ '^[1-9][0-9]{9}$'
      then digits !~ '^[1-9]0+$'
    when digits ~ '^90[0-9]{10}$'
      then pg_catalog.substr(digits, 3) !~ '^0+$'
    else false
  end
  from normalized;
$function$;

revoke all on function public.is_public_whatsapp_handoff_phone_valid(text)
  from public, anon, authenticated, service_role;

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
  v_public_phone text;
  v_private_whatsapp_phone text;
  v_whatsapp_opted_in boolean;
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
    ),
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
    v_public_phone,
    v_private_whatsapp_phone,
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

  -- Admin-managed listings first use an explicitly verified private HR email,
  -- then the application email published on the job, then the company's
  -- public profile email. If no email exists, the candidate can hand off the
  -- PDF through regular WhatsApp using the public listing/company phone.
  -- A private Meta recipient is never treated as a public phone destination.
  if v_admin_delivery then
    if v_recipient_email is not null and (
      char_length(v_recipient_email) not between 6 and 254
      or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ) then
      raise exception 'The employer application e-mail address is invalid.'
        using errcode = '22023';
    end if;

    if not public.is_public_whatsapp_handoff_phone_valid(v_public_phone) then
      v_public_phone := null;
    end if;

    if v_recipient_email is null
       and v_public_phone is null
       and not (
         _allow_whatsapp_delivery
         and v_private_whatsapp_phone is not null
         and v_whatsapp_opted_in
         and public.is_whatsapp_application_delivery_enabled()
       ) then
      raise exception 'A delivery destination must be configured: a public e-mail address or telephone number.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(
      _allow_whatsapp_delivery and v_admin_delivery
      and v_private_whatsapp_phone is not null
      and v_whatsapp_opted_in
      and public.is_whatsapp_application_delivery_enabled(),
      false
    ),
    case
      when _allow_whatsapp_delivery and v_admin_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled()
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

    -- Keep the legacy Business Platform lane for already-approved private
    -- recipients only. The production candidate action always passes false;
    -- the normal handoff is a candidate-side wa.me link and incurs no API fee.
    if _allow_whatsapp_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_private_whatsapp_phone);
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
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery
          and v_private_whatsapp_phone is not null then 'admin_email_and_legacy_whatsapp_api'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery then 'candidate_whatsapp_handoff'
        else 'employer_dashboard'
      end
    )
  );

  return v_application_id;
end;
$function$;

-- The four-argument compatibility wrapper is intentionally retained for older
-- Vercel instances; it delegates with WhatsApp API consent disabled.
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
as $compat$
begin
  return public.apply_to_job(
    _job_id,
    _cover_letter,
    _share_contact_email,
    _resume_id,
    false
  );
end;
$compat$;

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

  select
    coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(v_job.application_contact_email)), ''),
      nullif(lower(btrim(company.public_email)), '')
    ),
    recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.companies company
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = v_job.id
  where company.id = v_job.company_id;

  if (v_job.admin_published or v_job.admin_application_delivery)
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

    if v_phone is not null
       and v_application.whatsapp_delivery_consent
       and public.is_whatsapp_application_delivery_enabled() then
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
    join public.companies company on company.id = job.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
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
      and lower(btrim(o.recipient_email)) = coalesce(
        nullif(lower(btrim(recipient.recipient_email)), ''),
        nullif(lower(btrim(job.application_contact_email)), ''),
        nullif(lower(btrim(company.public_email)), '')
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
        when (j.admin_published or j.admin_application_delivery)
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
          and coalesce(
            nullif(lower(btrim(recipient.recipient_email)), ''),
            nullif(lower(btrim(j.application_contact_email)), ''),
            nullif(lower(btrim(c.public_email)), '')
          ) is null
          and public.is_public_whatsapp_handoff_phone_valid(
            coalesce(
              nullif(btrim(j.application_contact_phone), ''),
              nullif(btrim(c.phone), '')
            )
          )
          then case when a.resume_id is null then 'resume_missing' else 'candidate_action_required' end
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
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

create or replace function public.list_my_application_whatsapp_handoffs()
returns table(application_id uuid, phone text)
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
       select 1
       from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not exists (
       select 1
       from public.candidate_profiles cp
       where cp.user_id = v_actor
     )
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    coalesce(
      nullif(btrim(j.application_contact_phone), ''),
      nullif(btrim(c.phone), '')
    )::text
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where a.candidate_id = v_actor
    and a.resume_id is not null
    and a.status in ('submitted','reviewing','shortlisted')
    and (j.admin_published or j.admin_application_delivery)
    and not exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    )
    and coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(j.application_contact_email)), ''),
      nullif(lower(btrim(c.public_email)), '')
    ) is null
    and public.is_public_whatsapp_handoff_phone_valid(
      coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      )
    )
    and not exists (
      select 1
      from public.direct_application_email_outbox email
      where email.application_id = a.id
    )
    and not exists (
      select 1
      from public.direct_application_whatsapp_outbox whatsapp
      where whatsapp.application_id = a.id
    )
  order by a.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.list_my_application_whatsapp_handoffs()
  from public, anon, authenticated, service_role;
grant execute on function public.list_my_application_whatsapp_handoffs()
  to authenticated;


-- Admin publication must accept the same free public-contact routes as the
-- candidate application action. A public phone is sufficient without the
-- paid WhatsApp Business/API provider.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure
  );
  v_old := $old_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_whatsapp_phone is not null
         and recipient.whatsapp_opt_in_confirmed_at is not null
         and recipient.whatsapp_opt_in_confirmed_by is not null
         and public.is_whatsapp_application_delivery_enabled()
     ) then
    raise exception 'A valid e-mail or enabled, opted-in WhatsApp destination is required before admin publication.'
      using errcode = '22023';
  end if;$old_publication_gate$;
  v_new := $new_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and coalesce(
           nullif(lower(btrim(job.application_contact_email)), ''),
           nullif(lower(btrim(company.public_email)), '')
         ) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and public.is_public_whatsapp_handoff_phone_valid(
           coalesce(
             nullif(btrim(job.application_contact_phone), ''),
             nullif(btrim(company.phone), '')
           )
         )
     ) then
    raise exception 'A public application e-mail or valid public telephone number is required before admin publication.'
      using errcode = '22023';
  end if;$new_publication_gate$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update the admin publication delivery requirement.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

-- Public availability is consistent with the candidate-side phone normalizer.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_phone$and coalesce(j.application_contact_phone, c.phone) is not null$old_phone$;
  v_new := $new_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(j.application_contact_phone), ''),
          nullif(btrim(c.phone), '')
        )
      )$new_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job detail WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_phone$and coalesce(p.application_contact_phone, p.company_phone) is not null$old_search_phone$;
  v_new := $new_search_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(p.application_contact_phone), ''),
          nullif(btrim(p.company_phone), '')
        )
      )$new_search_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job search WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

    when digits ~ '^00[1-9][0-9]{7,14}$'
      then pg_catalog.substr(digits, 3) !~ '^[1-9]0+$'
    when digits ~ '^0[0-9]{10}$'
      then pg_catalog.substr(digits, 2) !~ '^0+$'
    when digits ~ '^[1-9][0-9]{9}$'
      then digits !~ '^[1-9]0+$'
    when digits ~ '^90[0-9]{10}$'
      then pg_catalog.substr(digits, 3) !~ '^0+$'
    else false
  end
  from normalized;
$function$;

revoke all on function public.is_public_whatsapp_handoff_phone_valid(text)
  from public, anon, authenticated, service_role;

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
  v_public_phone text;
  v_private_whatsapp_phone text;
  v_whatsapp_opted_in boolean;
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
    ),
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
    v_public_phone,
    v_private_whatsapp_phone,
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

  -- Admin-managed listings first use an explicitly verified private HR email,
  -- then the application email published on the job, then the company's
  -- public profile email. If no email exists, the candidate can hand off the
  -- PDF through regular WhatsApp using the public listing/company phone.
  -- A private Meta recipient is never treated as a public phone destination.
  if v_admin_delivery then
    if v_recipient_email is not null and (
      char_length(v_recipient_email) not between 6 and 254
      or v_recipient_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ) then
      raise exception 'The employer application e-mail address is invalid.'
        using errcode = '22023';
    end if;

    if not public.is_public_whatsapp_handoff_phone_valid(v_public_phone) then
      v_public_phone := null;
    end if;

    if v_recipient_email is null
       and v_public_phone is null
       and not (
         _allow_whatsapp_delivery
         and v_private_whatsapp_phone is not null
         and v_whatsapp_opted_in
         and public.is_whatsapp_application_delivery_enabled()
       ) then
      raise exception 'A delivery destination must be configured: a public e-mail address or telephone number.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.applications(
    job_id, candidate_id, cover_letter, resume_id,
    whatsapp_delivery_consent, whatsapp_delivery_consent_at
  ) values (
    _job_id, v_actor, btrim(_cover_letter), _resume_id,
    coalesce(
      _allow_whatsapp_delivery and v_admin_delivery
      and v_private_whatsapp_phone is not null
      and v_whatsapp_opted_in
      and public.is_whatsapp_application_delivery_enabled(),
      false
    ),
    case
      when _allow_whatsapp_delivery and v_admin_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled()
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

    -- Keep the legacy Business Platform lane for already-approved private
    -- recipients only. The production candidate action always passes false;
    -- the normal handoff is a candidate-side wa.me link and incurs no API fee.
    if _allow_whatsapp_delivery
       and v_private_whatsapp_phone is not null
       and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_private_whatsapp_phone);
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
        when v_admin_delivery and v_recipient_email is not null and _allow_whatsapp_delivery
          and v_private_whatsapp_phone is not null then 'admin_email_and_legacy_whatsapp_api'
        when v_admin_delivery and v_recipient_email is not null then 'admin_email'
        when v_admin_delivery then 'candidate_whatsapp_handoff'
        else 'employer_dashboard'
      end
    )
  );

  return v_application_id;
end;
$function$;

-- The four-argument compatibility wrapper is intentionally retained for older
-- Vercel instances; it delegates with WhatsApp API consent disabled.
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
as $compat$
begin
  return public.apply_to_job(
    _job_id,
    _cover_letter,
    _share_contact_email,
    _resume_id,
    false
  );
end;
$compat$;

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

  select
    coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(v_job.application_contact_email)), ''),
      nullif(lower(btrim(company.public_email)), '')
    ),
    recipient.recipient_whatsapp_phone
    into v_email, v_phone
  from public.companies company
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = v_job.id
  where company.id = v_job.company_id;

  if (v_job.admin_published or v_job.admin_application_delivery)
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

    if v_phone is not null
       and v_application.whatsapp_delivery_consent
       and public.is_whatsapp_application_delivery_enabled() then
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
    join public.companies company on company.id = job.company_id
    left join public.admin_job_application_recipients recipient
      on recipient.job_id = job.id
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
      and lower(btrim(o.recipient_email)) = coalesce(
        nullif(lower(btrim(recipient.recipient_email)), ''),
        nullif(lower(btrim(job.application_contact_email)), ''),
        nullif(lower(btrim(company.public_email)), '')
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
        when (j.admin_published or j.admin_application_delivery)
          and not exists (
            select 1
            from public.company_members member
            where member.company_id = j.company_id
              and member.status = 'active'
              and member.membership_role in ('owner','recruiter')
          )
          and coalesce(
            nullif(lower(btrim(recipient.recipient_email)), ''),
            nullif(lower(btrim(j.application_contact_email)), ''),
            nullif(lower(btrim(c.public_email)), '')
          ) is null
          and public.is_public_whatsapp_handoff_phone_valid(
            coalesce(
              nullif(btrim(j.application_contact_phone), ''),
              nullif(btrim(c.phone), '')
            )
          )
          then case when a.resume_id is null then 'resume_missing' else 'candidate_action_required' end
        when not a.whatsapp_delivery_consent then 'not_requested'
        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end
    )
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

create or replace function public.list_my_application_whatsapp_handoffs()
returns table(application_id uuid, phone text)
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
       select 1
       from public.profiles p
       where p.id = v_actor and p.status = 'active'
     )
     or not exists (
       select 1
       from public.candidate_profiles cp
       where cp.user_id = v_actor
     )
     or not public.can_view_employer_contacts() then
    raise exception 'An active candidate profile is required.'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    coalesce(
      nullif(btrim(j.application_contact_phone), ''),
      nullif(btrim(c.phone), '')
    )::text
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  left join public.admin_job_application_recipients recipient
    on recipient.job_id = j.id
  where a.candidate_id = v_actor
    and a.resume_id is not null
    and a.status in ('submitted','reviewing','shortlisted')
    and (j.admin_published or j.admin_application_delivery)
    and not exists (
      select 1
      from public.company_members member
      where member.company_id = j.company_id
        and member.status = 'active'
        and member.membership_role in ('owner','recruiter')
    )
    and coalesce(
      nullif(lower(btrim(recipient.recipient_email)), ''),
      nullif(lower(btrim(j.application_contact_email)), ''),
      nullif(lower(btrim(c.public_email)), '')
    ) is null
    and public.is_public_whatsapp_handoff_phone_valid(
      coalesce(
        nullif(btrim(j.application_contact_phone), ''),
        nullif(btrim(c.phone), '')
      )
    )
    and not exists (
      select 1
      from public.direct_application_email_outbox email
      where email.application_id = a.id
    )
    and not exists (
      select 1
      from public.direct_application_whatsapp_outbox whatsapp
      where whatsapp.application_id = a.id
    )
  order by a.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.list_my_application_whatsapp_handoffs()
  from public, anon, authenticated, service_role;
grant execute on function public.list_my_application_whatsapp_handoffs()
  to authenticated;


-- Admin publication must accept the same free public-contact routes as the
-- candidate application action. A public phone is sufficient without the
-- paid WhatsApp Business/API provider.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure
  );
  v_old := $old_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_whatsapp_phone is not null
         and recipient.whatsapp_opt_in_confirmed_at is not null
         and recipient.whatsapp_opt_in_confirmed_by is not null
         and public.is_whatsapp_application_delivery_enabled()
     ) then
    raise exception 'A valid e-mail or enabled, opted-in WhatsApp destination is required before admin publication.'
      using errcode = '22023';
  end if;$old_publication_gate$;
  v_new := $new_publication_gate$  if not exists (
       select 1
       from public.admin_job_application_recipients recipient
       where recipient.job_id = _job_id
         and recipient.recipient_email is not null
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and coalesce(
           nullif(lower(btrim(job.application_contact_email)), ''),
           nullif(lower(btrim(company.public_email)), '')
         ) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     )
     and not exists (
       select 1
       from public.jobs job
       join public.companies company on company.id = job.company_id
       where job.id = _job_id
         and public.is_public_whatsapp_handoff_phone_valid(
           coalesce(
             nullif(btrim(job.application_contact_phone), ''),
             nullif(btrim(company.phone), '')
           )
         )
     ) then
    raise exception 'A public application e-mail or valid public telephone number is required before admin publication.'
      using errcode = '22023';
  end if;$new_publication_gate$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update the admin publication delivery requirement.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

-- Public availability is consistent with the candidate-side phone normalizer.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );
  v_old := $old_phone$and coalesce(j.application_contact_phone, c.phone) is not null$old_phone$;
  v_new := $new_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(j.application_contact_phone), ''),
          nullif(btrim(c.phone), '')
        )
      )$new_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job detail WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );
  v_old := $old_search_phone$and coalesce(p.application_contact_phone, p.company_phone) is not null$old_search_phone$;
  v_new := $new_search_phone$and public.is_public_whatsapp_handoff_phone_valid(
        coalesce(
          nullif(btrim(p.application_contact_phone), ''),
          nullif(btrim(p.company_phone), '')
        )
      )$new_search_phone$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not align public job search WhatsApp availability with phone validation.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;
