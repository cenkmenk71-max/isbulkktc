begin;

alter table public.payment_confirmations
  add column if not exists payment_instruction_version_id uuid
    references public.payment_instruction_versions(id) on delete restrict,
  add column if not exists transfer_sender_name text,
  add column if not exists transfer_reference text,
  add column if not exists transfer_transferred_at timestamptz,
  add column if not exists transfer_submitted_at timestamptz,
  add column if not exists transfer_submitted_by uuid
    references auth.users(id) on delete set null;

alter table public.payment_confirmations
  drop constraint if exists payment_confirmations_status_check,
  drop constraint if exists payment_confirmations_review_state_check,
  drop constraint if exists payment_confirmations_transfer_fields_check,
  drop constraint if exists payment_confirmations_instruction_snapshot_check;

alter table public.payment_confirmations add constraint payment_confirmations_instruction_snapshot_check CHECK (((status <> ALL (ARRAY['pending'::text, 'payment_submitted'::text, 'confirmed'::text])) OR (payment_instruction_version_id IS NOT NULL)));
alter table public.payment_confirmations add constraint payment_confirmations_review_state_check CHECK ((((status = ANY (ARRAY['pending'::text, 'payment_submitted'::text])) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR ((status = ANY (ARRAY['confirmed'::text, 'rejected'::text])) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))));
alter table public.payment_confirmations add constraint payment_confirmations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'payment_submitted'::text, 'confirmed'::text, 'rejected'::text])));
alter table public.payment_confirmations add constraint payment_confirmations_transfer_fields_check CHECK (((status <> ALL (ARRAY['payment_submitted'::text, 'confirmed'::text])) OR ((payment_instruction_version_id IS NOT NULL) AND (transfer_sender_name IS NOT NULL) AND ((char_length(btrim(transfer_sender_name)) >= 2) AND (char_length(btrim(transfer_sender_name)) <= 120)) AND (transfer_reference IS NOT NULL) AND ((char_length(btrim(transfer_reference)) >= 2) AND (char_length(btrim(transfer_reference)) <= 128)) AND (transfer_transferred_at IS NOT NULL) AND (transfer_submitted_at IS NOT NULL) AND (transfer_submitted_by IS NOT NULL))));

CREATE INDEX payment_confirmations_instruction_version_idx ON public.payment_confirmations USING btree (payment_instruction_version_id);
CREATE UNIQUE INDEX payment_confirmations_transfer_reference_uidx ON public.payment_confirmations USING btree (upper(regexp_replace(btrim(transfer_reference), '[[:space:]]'::text, ''::text, 'g'::text))) WHERE ((status = ANY (ARRAY['payment_submitted'::text, 'confirmed'::text])) AND (transfer_reference IS NOT NULL));
CREATE INDEX payment_confirmations_transfer_submitted_by_idx ON public.payment_confirmations USING btree (transfer_submitted_by);

grant select on public.payment_instruction_versions to authenticated;
drop policy if exists payment_instruction_versions_company_read on public.payment_instruction_versions;
create policy payment_instruction_versions_company_read
  on public.payment_instruction_versions
  for select to authenticated
  using (
    exists (
      select 1
      from public.company_members member_row
      join public.companies company_row on company_row.id = member_row.company_id
      where member_row.user_id = (select auth.uid())
        and member_row.status = 'active'
        and member_row.membership_role in ('owner','recruiter','billing')
        and company_row.verification_status = 'verified'
        and (
          (
            payment_instruction_versions.active_from <= pg_catalog.now()
            and (
              payment_instruction_versions.active_to is null
              or payment_instruction_versions.active_to > pg_catalog.now()
            )
          )
          or exists (
            select 1
            from public.payment_confirmations payment_row
            where payment_row.company_id = member_row.company_id
              and payment_row.payment_instruction_version_id = payment_instruction_versions.id
          )
        )
    )
  );

CREATE OR REPLACE FUNCTION public.is_valid_iban(_iban text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  normalized text := upper(regexp_replace(coalesce(_iban,''), '[[:space:]]', '', 'g'));
  rearranged text;
  character text;
  expanded text;
  remainder integer := 0;
  i integer;
  j integer;
begin
  if normalized !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' then
    return false;
  end if;

  rearranged := substring(normalized from 5) || substring(normalized from 1 for 4);
  for i in 1..char_length(rearranged) loop
    character := substring(rearranged from i for 1);
    if character >= '0' and character <= '9' then
      remainder := (remainder * 10 + character::integer) % 97;
    else
      expanded := (ascii(character) - 55)::text;
      for j in 1..char_length(expanded) loop
        remainder := (remainder * 10 + substring(expanded from j for 1)::integer) % 97;
      end loop;
    end if;
  end loop;

  return remainder = 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_payment_instructions(_beneficiary_name text, _bank_name text, _iban_restricted_value text, _currency text DEFAULT 'TRY'::text, _instructions text DEFAULT NULL::text, _active_from timestamp with time zone DEFAULT now(), _active_to timestamp with time zone DEFAULT NULL::timestamp with time zone, _created_by uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := auth.uid();
  effective_actor uuid;
  created_id uuid;
  normalized_iban text := upper(regexp_replace(btrim(coalesce(_iban_restricted_value,'')), '[[:space:]]', '', 'g'));
  active_from_value timestamptz := coalesce(_active_from, now());
begin
  if auth.role() = 'service_role' then
    effective_actor := _created_by;
  elsif auth.role() = 'authenticated' and public.has_platform_role('platform_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null or not exists (
    select 1 from auth.users where id = effective_actor
  ) then
    raise exception 'A valid payment-instruction actor is required.'
      using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(_beneficiary_name,''))) not between 2 and 120
     or char_length(btrim(coalesce(_bank_name,''))) not between 2 and 120
     or _currency <> 'TRY'
     or not public.is_valid_iban(normalized_iban)
     or (_instructions is not null and char_length(_instructions) > 5000)
     or (_active_to is not null and _active_to <= active_from_value)
  then
    raise exception 'The bank instruction details are invalid; use a valid IBAN and TRY account.'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('payment-instruction-version', 0));

  update public.payment_instruction_versions
  set active_to = active_from_value
  where active_from < active_from_value
    and (active_to is null or active_to > active_from_value);

  insert into public.payment_instruction_versions (
    beneficiary_name, bank_name, iban_restricted_value, currency,
    instructions, active_from, active_to, created_by
  )
  values (
    btrim(_beneficiary_name), btrim(_bank_name), normalized_iban, 'TRY',
    nullif(btrim(_instructions), ''), active_from_value, _active_to, effective_actor
  )
  returning id into created_id;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    effective_actor,
    'payment_instructions.updated',
    'payment_instruction_version',
    created_id,
    pg_catalog.jsonb_build_object('currency','TRY','iban_checksum_valid',true)
  );

  return created_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_payment_confirmation(_company_id uuid, _package_id uuid, _duration_days integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := (select auth.uid());
  company_row public.companies%rowtype;
  package_row public.job_packages%rowtype;
  plan_row public.listing_plans%rowtype;
  instruction_row public.payment_instruction_versions%rowtype;
  selected_price integer;
  created_id uuid;
  request_reference_value text;
  existing_row public.payment_confirmations%rowtype;
begin
  if actor_id is null or not exists (
    select 1 from public.profiles profile_row
    where profile_row.id = actor_id and profile_row.status = 'active'
  ) then
    raise exception 'An active authenticated company member is required.'
      using errcode = '42501';
  end if;

  if _duration_days not in (1,7,30) then
    raise exception 'The selected listing duration is invalid.'
      using errcode = '22023';
  end if;

  select company.* into company_row
  from public.companies company
  where company.id = _company_id
  for update;

  if not found or company_row.verification_status <> 'verified'
     or not public.is_active_company_member(
       _company_id, array['owner','recruiter','billing']::public.company_role[]
     ) then
    raise exception 'A verified company with an authorized active member is required.'
      using errcode = '42501';
  end if;

  select instruction.* into instruction_row
  from public.payment_instruction_versions instruction
  where instruction.active_from <= pg_catalog.now()
    and (instruction.active_to is null or instruction.active_to > pg_catalog.now())
  order by instruction.active_from desc, instruction.created_at desc
  limit 1
  for share;

  if not found then
    raise exception 'IBAN payment instructions are not configured. Contact the platform team.'
      using errcode = 'P0001';
  end if;

  select package.* into package_row
  from public.job_packages package
  where package.id = _package_id and package.is_active
  for share;

  if not found then
    raise exception 'The selected operational package is unavailable.'
      using errcode = '22023';
  end if;

  select plan.* into plan_row
  from public.listing_plans plan
  where plan.code = package_row.code and plan.is_active
  for share;

  if not found or plan_row.listing_count is null
     or plan_row.listing_count <> package_row.max_active_jobs then
    raise exception 'The public package and operational entitlement are not aligned.'
      using errcode = '22023';
  end if;

  selected_price := case _duration_days
    when 1 then plan_row.price_1
    when 7 then plan_row.price_7
    when 30 then plan_row.price_30
  end;

  if selected_price is null or selected_price <= 0 then
    raise exception 'The selected package duration is not available for purchase.'
      using errcode = '22023';
  end if;

  select payment.* into existing_row
  from public.payment_confirmations payment
  where payment.company_id = _company_id
    and payment.status in ('pending','payment_submitted')
  order by payment.requested_at desc
  limit 1
  for update;

  if found then
    if existing_row.package_id = _package_id
       and existing_row.duration_days = _duration_days
       and existing_row.status = 'pending' then
      return existing_row.id;
    end if;
    if existing_row.package_id = _package_id
       and existing_row.duration_days = _duration_days
       and existing_row.status = 'payment_submitted' then
      return existing_row.id;
    end if;
    raise exception 'A package payment request is already open for this company. Complete or cancel it before starting another.'
      using errcode = 'P0001';
  end if;

  request_reference_value := 'IBK-' || upper(
    substring(replace(gen_random_uuid()::text, '-', '') from 1 for 12)
  );

  insert into public.payment_confirmations (
    company_id, package_id, amount, currency, request_reference, requested_by,
    duration_days, package_code_snapshot, package_name_snapshot,
    max_active_jobs_snapshot, status, payment_instruction_version_id
  )
  values (
    _company_id, _package_id, selected_price, 'TRY', request_reference_value, actor_id,
    _duration_days, package_row.code, package_row.display_name,
    package_row.max_active_jobs, 'pending', instruction_row.id
  )
  returning id into created_id;

  insert into public.audit_logs(actor_id,action,resource_type,resource_id,metadata_redacted)
  values (
    actor_id,'payment_confirmation.requested','payment_confirmation',created_id,
    pg_catalog.jsonb_build_object(
      'company_id',_company_id,'package_code',package_row.code,
      'duration_days',_duration_days,'amount',selected_price,'currency','TRY',
      'payment_instruction_version_id',instruction_row.id
    )
  );

  return created_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_package_payment(_confirmation_id uuid, _sender_name text, _transfer_reference text, _transferred_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := (select auth.uid());
  payment_row public.payment_confirmations%rowtype;
  normalized_sender text := btrim(coalesce(_sender_name,''));
  normalized_reference text := upper(regexp_replace(btrim(coalesce(_transfer_reference,'')), '[[:space:]]', '', 'g'));
  transfer_time timestamptz := _transferred_at;
begin
  if actor_id is null or not exists (
    select 1 from public.profiles profile_row
    where profile_row.id = actor_id and profile_row.status = 'active'
  ) then
    raise exception 'An active authenticated company member is required.'
      using errcode = '42501';
  end if;

  if char_length(normalized_sender) not between 2 and 120
     or normalized_reference !~ '^[A-Z0-9][A-Z0-9._/-]{0,127}$'
     or transfer_time is null
     or transfer_time < pg_catalog.now() - interval '90 days'
     or transfer_time > pg_catalog.now() + interval '5 minutes'
  then
    raise exception 'The bank transfer details are invalid.'
      using errcode = '22023';
  end if;

  select payment_row_alias.* into payment_row
  from public.payment_confirmations payment_row_alias
  where payment_row_alias.id = _confirmation_id
  for update;

  if not found or payment_row.status <> 'pending'
     or payment_row.payment_instruction_version_id is null
     or not public.is_active_company_member(
       payment_row.company_id, array['owner','recruiter','billing']::public.company_role[]
     )
     or not exists (
       select 1 from public.companies company
       where company.id = payment_row.company_id
         and company.verification_status = 'verified'
     )
  then
    raise exception 'The package request is not available for this account.'
      using errcode = '42501';
  end if;

  update public.payment_confirmations
  set status = 'payment_submitted',
      transfer_sender_name = normalized_sender,
      transfer_reference = normalized_reference,
      transfer_transferred_at = transfer_time,
      transfer_submitted_at = pg_catalog.now(),
      transfer_submitted_by = actor_id
  where id = _confirmation_id;

  insert into public.audit_logs(actor_id,action,resource_type,resource_id,metadata_redacted)
  values (
    actor_id,'payment_confirmation.transfer_submitted','payment_confirmation',_confirmation_id,
    pg_catalog.jsonb_build_object(
      'company_id',payment_row.company_id,
      'request_reference',payment_row.request_reference,
      'transfer_reference_hash',pg_catalog.md5(normalized_reference),
      'amount',payment_row.amount,'currency',payment_row.currency
    )
  );

  return _confirmation_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_confirm_payment(_confirmation_id uuid, _bank_reference_normalized text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := (select auth.uid());
  confirmation_row public.payment_confirmations%rowtype;
  company_row public.companies%rowtype;
  package_row public.job_packages%rowtype;
  normalized_bank_reference text := upper(
    regexp_replace(btrim(coalesce(_bank_reference_normalized,'')), '[[:space:]]', '', 'g')
  );
  now_at timestamptz := pg_catalog.now();
  assignment_id uuid;
begin
  if actor_id is null or not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if normalized_bank_reference !~ '^[A-Z0-9][A-Z0-9._/-]{0,127}$' then
    raise exception 'A valid bank statement reference is required.'
      using errcode = '22023';
  end if;

  select payment.* into confirmation_row
  from public.payment_confirmations payment
  where payment.id = _confirmation_id
  for update;

  if not found or confirmation_row.status <> 'payment_submitted' then
    raise exception 'Only a submitted bank transfer can be confirmed.'
      using errcode = '22023';
  end if;

  select company.* into company_row
  from public.companies company
  where company.id = confirmation_row.company_id
  for update;

  if not found or company_row.verification_status <> 'verified' then
    raise exception 'A verified company is required to activate the package.'
      using errcode = '42501';
  end if;

  select package.* into package_row
  from public.job_packages package
  where package.id = confirmation_row.package_id and package.is_active
  for share;

  if not found or package_row.code <> confirmation_row.package_code_snapshot then
    raise exception 'The requested operational package is no longer available or changed.'
      using errcode = '22023';
  end if;

  update public.company_job_package_assignments
  set revoked_at = now_at
  where company_id = confirmation_row.company_id and revoked_at is null;

  insert into public.company_job_package_assignments (
    company_id,package_id,max_active_jobs_snapshot,job_duration_days_snapshot,
    assigned_by,starts_at,expires_at
  )
  values (
    confirmation_row.company_id,confirmation_row.package_id,
    confirmation_row.max_active_jobs_snapshot,confirmation_row.duration_days,
    actor_id,now_at,null
  )
  returning id into assignment_id;

  update public.payment_confirmations
  set status = 'confirmed',
      reviewed_by = actor_id,
      reviewed_at = now_at,
      bank_reference_normalized = normalized_bank_reference
  where id = _confirmation_id;

  insert into public.audit_logs(actor_id,action,resource_type,resource_id,metadata_redacted)
  values (
    actor_id,'payment_confirmation.confirmed','payment_confirmation',_confirmation_id,
    pg_catalog.jsonb_build_object(
      'company_id',confirmation_row.company_id,
      'package_code',confirmation_row.package_code_snapshot,
      'package_name',confirmation_row.package_name_snapshot,
      'max_active_jobs',confirmation_row.max_active_jobs_snapshot,
      'duration_days',confirmation_row.duration_days,
      'amount',confirmation_row.amount,'currency',confirmation_row.currency,
      'bank_reference_hash',pg_catalog.md5(normalized_bank_reference),
      'assignment_id',assignment_id
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reject_payment_confirmation(_confirmation_id uuid, _review_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := (select auth.uid());
  confirmation_row public.payment_confirmations%rowtype;
  normalized_note text := btrim(coalesce(_review_note,''));
begin
  if actor_id is null or not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if char_length(normalized_note) not between 1 and 2000 then
    raise exception 'A reason is required when rejecting a payment request.'
      using errcode = '22023';
  end if;

  select payment.* into confirmation_row
  from public.payment_confirmations payment
  where payment.id = _confirmation_id
  for update;

  if not found or confirmation_row.status not in ('pending','payment_submitted') then
    raise exception 'Only an open package payment request can be rejected.'
      using errcode = '22023';
  end if;

  update public.payment_confirmations
  set status = 'rejected',
      reviewed_by = actor_id,
      reviewed_at = pg_catalog.now(),
      review_note = normalized_note
  where id = _confirmation_id;

  insert into public.audit_logs(actor_id,action,resource_type,resource_id,metadata_redacted)
  values (
    actor_id,'payment_confirmation.rejected','payment_confirmation',_confirmation_id,
    pg_catalog.jsonb_build_object(
      'company_id',confirmation_row.company_id,
      'package_code',confirmation_row.package_code_snapshot,
      'was_transfer_submitted',confirmation_row.status = 'payment_submitted',
      'reason',normalized_note
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_company_profile(_company_id uuid, _company_name text, _profile_description text, _categories text[], _website text, _phone text, _public_email text, _address text, _municipality text, _directory_entry_id text DEFAULT NULL::text, _directory_location_index integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_company public.companies%rowtype;
  v_submission_id uuid;
begin
  if v_actor_id is null or not exists (
    select 1 from public.profiles profile_row
    where profile_row.id = v_actor_id and profile_row.status = 'active'
  ) then
    raise exception 'An authenticated active user is required.'
      using errcode = '42501';
  end if;

  select * into v_company
  from public.companies
  where id = _company_id
  for update;

  if not found then
    raise exception 'Company not found.'
      using errcode = '22023';
  end if;

  if not public.is_active_company_member(
    _company_id, array['owner']::public.company_role[]
  ) then
    raise exception 'Only the active company owner can finalize the profile.'
      using errcode = '42501';
  end if;

  if _company_name is null or char_length(btrim(_company_name)) < 2
     or char_length(btrim(_company_name)) > 120 then
    raise exception 'Company name must be between 2 and 120 characters.'
      using errcode = '22023';
  end if;

  if _profile_description is not null and char_length(_profile_description) > 2000 then
    raise exception 'Profile description must not exceed 2000 characters.'
      using errcode = '22023';
  end if;

  if _categories is not null then
    if cardinality(_categories) > 12 then
      raise exception 'Maximum 12 categories allowed.' using errcode = '22023';
    end if;
    if exists (
      select 1 from unnest(_categories) as category_row(value)
      where category_row.value is null
         or char_length(category_row.value) < 1
         or char_length(category_row.value) > 80
    ) then
      raise exception 'Each category must be between 1 and 80 characters.'
        using errcode = '22023';
    end if;
  end if;

  if _website is not null and _website <> '' and _website !~* '^https?://' then
    raise exception 'Website must be a valid HTTP/HTTPS URL.'
      using errcode = '22023';
  end if;

  if _phone is not null and char_length(_phone) > 80 then
    raise exception 'Phone must not exceed 80 characters.' using errcode = '22023';
  end if;

  if _public_email is not null and _public_email <> ''
     and _public_email !~* '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$' then
    raise exception 'Public email must be a valid email address.'
      using errcode = '22023';
  end if;

  if _address is not null and char_length(_address) > 240 then
    raise exception 'Address must not exceed 240 characters.' using errcode = '22023';
  end if;

  if _municipality is not null and char_length(_municipality) > 120 then
    raise exception 'Municipality must not exceed 120 characters.'
      using errcode = '22023';
  end if;

  update public.companies
  set name = btrim(_company_name),
      verification_status = 'pending',
      profile_description = coalesce(nullif(btrim(_profile_description),''),''),
      categories = _categories,
      website = nullif(_website,''),
      phone = nullif(_phone,''),
      public_email = nullif(_public_email,''),
      address = nullif(_address,''),
      municipality = nullif(_municipality,''),
      directory_entry_id = _directory_entry_id,
      directory_location_index = _directory_location_index,
      updated_at = pg_catalog.now()
  where id = _company_id;

  select submission.id into v_submission_id
  from public.company_profile_submissions submission
  where submission.company_id = _company_id
    and submission.status = 'pending'
  order by submission.created_at desc
  limit 1
  for update;

  if v_submission_id is null then
    insert into public.company_profile_submissions(
      company_id,submitted_by,company_name,profile_description,categories,
      website,phone,public_email,address,municipality,
      directory_entry_id,directory_location_index,status
    )
    values (
      _company_id,v_actor_id,btrim(_company_name),
      coalesce(nullif(btrim(_profile_description),''),''),
      coalesce(_categories,'{}'::text[]),nullif(_website,''),nullif(_phone,''),
      nullif(_public_email,''),nullif(_address,''),nullif(_municipality,''),
      _directory_entry_id,_directory_location_index,'pending'
    )
    returning id into v_submission_id;
  else
    update public.company_profile_submissions
    set submitted_by = v_actor_id,
        company_name = btrim(_company_name),
        profile_description = coalesce(nullif(btrim(_profile_description),''),''),
        categories = coalesce(_categories,'{}'::text[]),
        website = nullif(_website,''),
        phone = nullif(_phone,''),
        public_email = nullif(_public_email,''),
        address = nullif(_address,''),
        municipality = nullif(_municipality,''),
        directory_entry_id = _directory_entry_id,
        directory_location_index = _directory_location_index,
        status = 'pending',
        review_note = null,
        reviewed_by = null,
        reviewed_at = null,
        updated_at = pg_catalog.now()
    where id = v_submission_id;
  end if;

  insert into public.audit_logs(actor_id,action,resource_type,resource_id,metadata_redacted)
  values (
    v_actor_id,'company.profile.finalized','company',_company_id,
    pg_catalog.jsonb_build_object(
      'verification_status','pending',
      'profile_submission_id',v_submission_id,
      'profile_updated',true
    )
  );
end;
$function$;

revoke all on function public.is_valid_iban(text) from public, anon, authenticated;
revoke all on function public.admin_save_payment_instructions(text,text,text,text,text,timestamptz,timestamptz,uuid)
  from public, anon, authenticated;
grant execute on function public.admin_save_payment_instructions(text,text,text,text,text,timestamptz,timestamptz,uuid)
  to authenticated, service_role;
revoke all on function public.submit_package_payment(uuid,text,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.submit_package_payment(uuid,text,text,timestamptz)
  to authenticated;

commit;
