-- Normal employer-owned listing workflow requires both verified company
-- status and a confirmed Auth email. The platform-admin manual path remains
-- separate and deliberately does not inherit this requirement.

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.submit_job_for_review(uuid)'::pg_catalog.regprocedure
  );

  v_old := $old$
  if not exists (
    select 1 from public.companies as c
    where c.id = v_job.company_id
      and c.verification_status = 'verified'
  ) then
    raise exception 'The company must be verified before job review.'
      using errcode = '42501';
  end if;
$old$;

  v_new := $new$
  if not exists (
    select 1 from public.companies as c
    where c.id = v_job.company_id
      and c.verification_status = 'verified'
  ) then
    raise exception 'The company must be verified before job review.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users as employer_user
    where employer_user.id = v_actor
      and employer_user.email_confirmed_at is not null
  ) then
    raise exception 'A verified employer email address is required before submitting a job for review.'
      using errcode = '42501';
  end if;
$new$;

  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected company verification guard was not found in submit_job_for_review.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.publish_approved_job(uuid)'::pg_catalog.regprocedure
  );

  v_old := $old$
  if not found or v_company.verification_status <> 'verified' then
    raise exception 'The company must be verified to publish a job.'
      using errcode = '42501';
  end if;
$old$;

  v_new := $new$
  if not found or v_company.verification_status <> 'verified' then
    raise exception 'The company must be verified to publish a job.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users as employer_user
    where employer_user.id = v_actor
      and employer_user.email_confirmed_at is not null
  ) then
    raise exception 'A verified employer email address is required before publishing a job.'
      using errcode = '42501';
  end if;
$new$;

  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected company verification guard was not found in publish_approved_job.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;


-- Do not advertise or publish a WhatsApp-only listing while the Meta channel
-- is disabled. E-mail remains independently usable whenever it is configured.
do $delivery_guards$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_update_job_application_contact(uuid,text,text,boolean)'::pg_catalog.regprocedure
  );
  v_old := $old$
  select j.* into v_job
  from public.jobs j
  where j.id = _job_id and j.publication_source = 'platform'
  for update;
$old$;
  v_new := $new$
  if v_phone is not null and not public.is_whatsapp_application_delivery_enabled() then
    raise exception 'WhatsApp application delivery is not configured.'
      using errcode = '22023';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = _job_id and j.publication_source = 'platform'
  for update;
$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected admin recipient lookup was not found.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure
  );
  v_old := $old$
   if not exists (
        select 1
        from public.admin_job_application_recipients recipient
        where recipient.job_id = _job_id
      ) then
     raise exception 'A private application delivery e-mail must be configured before admin publication.'
       using errcode = '22023';
   end if;
$old$;
  v_new := $new$
   if not exists (
        select 1
        from public.admin_job_application_recipients recipient
        where recipient.job_id = _job_id
          and (
            recipient.recipient_email is not null
            or (
              recipient.recipient_whatsapp_phone is not null
              and recipient.whatsapp_opt_in_confirmed_at is not null
              and recipient.whatsapp_opt_in_confirmed_by is not null
              and public.is_whatsapp_application_delivery_enabled()
            )
          )
      ) then
     raise exception 'An active e-mail or enabled, employer-opted-in WhatsApp destination is required before admin publication.'
       using errcode = '22023';
   end if;
$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected admin publication delivery guard was not found.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.apply_to_job(uuid,text,boolean,uuid,boolean)'::pg_catalog.regprocedure
  );
  v_old := $old$
    if v_recipient_email is null and not (v_phone is not null and v_whatsapp_opted_in) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
$old$;
  v_new := $new$
    if v_recipient_email is null and not (
      v_phone is not null
      and v_whatsapp_opted_in
      and public.is_whatsapp_application_delivery_enabled()
    ) then
      raise exception 'An e-mail or an opted-in WhatsApp destination must be configured for this listing.'
        using errcode = '22023';
    end if;
$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected candidate application delivery guard was not found.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$delivery_guards$;

 
-- Verified platform listings without an assigned employer remain eligible for
-- candidate applications. The platform admin's unassigned-application queue
-- can then assign an owner; no private direct-delivery route is inferred.
do $ownerless_application$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.apply_to_job(uuid,text,boolean,uuid,boolean)'::pg_catalog.regprocedure
  );
  v_old := $old$
  if not v_admin_delivery and not coalesce(v_has_active_employer, false) then
    raise exception 'The employer account is not ready to receive applications.'
      using errcode = '22023';
  end if;
$old$;
  v_new := $new$
  -- Verified, publicly published jobs may receive applications before an
  -- employer owner is assigned. They remain visible in the admin assignment
  -- queue; no direct CV recipient is inferred from public company contacts.
$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected unassigned-company application guard was not found.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$ownerless_application$;
