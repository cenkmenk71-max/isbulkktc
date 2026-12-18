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



-- Private feature gate for Meta WhatsApp application delivery. It is disabled
-- until the server confirms the credentials and approved template are present.
create table if not exists public.platform_delivery_channels (
  channel text primary key check (channel = 'whatsapp_application'),
  enabled boolean not null default false,
  template_name text,
  template_language text,
  updated_at timestamptz not null default now(),
  constraint platform_delivery_channels_template_check check (
    (enabled and template_name ~ '^[A-Za-z0-9_]+ while the Meta channel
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

      and template_language ~ '^[a-z]{2}(_[A-Z]{2})? while the Meta channel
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
)
    or
    (not enabled and template_name is null and template_language is null)
  )
);

insert into public.platform_delivery_channels(channel, enabled)
values ('whatsapp_application', false)
on conflict (channel) do nothing;

alter table public.platform_delivery_channels enable row level security;
alter table public.platform_delivery_channels force row level security;
revoke all on table public.platform_delivery_channels
  from public, anon, authenticated, service_role;

create or replace function public.is_whatsapp_application_delivery_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select channel_row.enabled
    from public.platform_delivery_channels as channel_row
    where channel_row.channel = 'whatsapp_application'
  ), false);
$function$;

revoke all on function public.is_whatsapp_application_delivery_enabled()
  from public, anon, authenticated, service_role;

create or replace function public.admin_set_whatsapp_application_delivery_enabled(
  _enabled boolean,
  _template_name text,
  _template_language text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_name text := nullif(pg_catalog.btrim(coalesce(_template_name, '')), '');
  v_language text := nullif(pg_catalog.btrim(coalesce(_template_language, '')), '');
begin
  if v_actor is null
     or not exists (
       select 1 from public.profiles as profile_row
       where profile_row.id = v_actor
         and profile_row.status = 'active'
     )
     or not public.has_platform_role('platform_admin')
     or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _enabled is true then
    if v_name is null or v_name !~ '^[A-Za-z0-9_]+ while the Meta channel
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

       or v_language is null or v_language !~ '^[a-z]{2}(_[A-Z]{2})? while the Meta channel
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
 then
      raise exception 'An approved WhatsApp template name and language are required.'
        using errcode = '22023';
    end if;
  else
    v_name := null;
    v_language := null;
  end if;

  insert into public.platform_delivery_channels(
    channel, enabled, template_name, template_language, updated_at
  ) values (
    'whatsapp_application', coalesce(_enabled, false), v_name, v_language, now()
  )
  on conflict (channel) do update
    set enabled = excluded.enabled,
        template_name = excluded.template_name,
        template_language = excluded.template_language,
        updated_at = now();
end;
$function$;

revoke all on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_whatsapp_application_delivery_enabled(boolean,text,text)
  to authenticated;

-- The initial admin-import migration predates the private recipient table.
-- Redefine its RPC after that table exists: email is optional at creation time,
-- and any supplied address is stored privately, never in the public jobs row.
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
     or not exists (
       select 1 from public.profiles as profile_row
       where profile_row.id = v_actor and profile_row.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _jobs is null
     or pg_catalog.jsonb_typeof(_jobs) is distinct from 'array'
     or pg_catalog.jsonb_array_length(_jobs) not between 1 and 25 then
    raise exception 'Between 1 and 25 listings are required.'
      using errcode = '22023';
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(_jobs)
  loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'Every listing must be a JSON object.'
        using errcode = '22023';
    end if;

    v_company_text := v_item ->> 'companyId';
    if v_company_text is null
       or v_company_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12} while the Meta channel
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
 then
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
    v_application_email := nullif(
      pg_catalog.lower(pg_catalog.btrim(coalesce(v_item ->> 'applicationContactEmail', ''))),
      ''
    );

    if pg_catalog.char_length(v_title) not between 5 and 140
       or pg_catalog.char_length(v_slug) not between 2 and 100
       or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)* while the Meta channel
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

       or pg_catalog.char_length(v_summary) not between 20 and 500
       or pg_catalog.char_length(v_description) not between 50 and 20000
       or pg_catalog.char_length(v_requirements) > 10000
       or pg_catalog.char_length(v_responsibilities) > 10000
       or v_job_type not in ('full_time','part_time','contract','temporary','internship','freelance')
       or v_workplace_mode not in ('on_site','hybrid','remote')
       or (v_district is not null and v_district not in ('Lefkoşa','Mağusa','Girne','İskele','Güzelyurt','Lefke'))
       or (
         v_application_email is not null
         and (
           pg_catalog.char_length(v_application_email) not between 6 and 254
           or v_application_email !~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+ while the Meta channel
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

         )
       ) then
      raise exception 'One or more listing fields or the optional application e-mail are invalid.'
        using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.companies as company_row
      where company_row.id = v_company_id
    ) then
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
      'platform', null, true
    ) returning id into v_job_id;

    if v_application_email is not null then
      insert into public.admin_job_application_recipients(
        job_id, recipient_email, configured_by
      ) values (
        v_job_id, v_application_email, v_actor
      );
    end if;

    insert into public.audit_logs(
      actor_id, action, resource_type, resource_id, metadata_redacted
    ) values (
      v_actor, 'job.admin_created', 'job', v_job_id,
      pg_catalog.jsonb_build_object(
        'company_id', v_company_id,
        'status', 'pending_review',
        'publication_source', 'platform',
        'application_delivery_configured', v_application_email is not null
      )
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

revoke all on function public.admin_bulk_create_jobs(jsonb)
  from public, anon, service_role;
grant execute on function public.admin_bulk_create_jobs(jsonb)
  to authenticated;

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
