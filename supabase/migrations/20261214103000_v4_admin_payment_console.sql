begin;

-- Admin-only read model for the live IBAN payment workflow. Do not expose the
-- underlying orders, payment submissions or bank instructions through broad
-- table policies; the RPC returns only the fields needed by the console.
create or replace function public.admin_list_payment_review_queue()
returns table (
  order_id uuid,
  submission_id uuid,
  company_id uuid,
  company_name text,
  company_slug text,
  order_status public.order_status,
  submission_status public.payment_submission_status,
  order_total_minor integer,
  order_currency text,
  order_reference_code text,
  package_name text,
  plan_code text,
  job_credits integer,
  duration_days integer,
  submitted_amount_minor integer,
  submission_currency text,
  sender_name text,
  transfer_reference text,
  transferred_at timestamptz,
  submitted_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  return query
  select
    order_row.id,
    submission.id,
    order_row.company_id,
    company_row.name,
    company_row.slug,
    order_row.status,
    submission.status,
    order_row.total_minor,
    order_row.currency,
    order_row.reference_code,
    coalesce(order_row.package_snapshot ->> 'name', ''),
    coalesce(order_row.package_snapshot ->> 'plan_code', ''),
    case
      when coalesce(order_row.package_snapshot ->> 'job_credits', '') ~ '^[0-9]{1,6}$'
        then (order_row.package_snapshot ->> 'job_credits')::integer
      else 0
    end,
    case
      when coalesce(order_row.package_snapshot ->> 'duration_days', '') ~ '^[0-9]{1,6}$'
        then (order_row.package_snapshot ->> 'duration_days')::integer
      else 0
    end,
    submission.amount_minor,
    submission.currency,
    submission.sender_name,
    submission.transfer_reference,
    submission.transferred_at,
    submission.created_at,
    order_row.expires_at
  from public.orders as order_row
  join public.companies as company_row
    on company_row.id = order_row.company_id
  join public.payment_submissions as submission
    on submission.order_id = order_row.id
  where order_row.status in ('payment_submitted', 'payment_under_review')
    and submission.status in ('submitted', 'under_review')
  order by submission.created_at asc, submission.id
  limit 100;
end;
$function$;

revoke all on function public.admin_list_payment_review_queue()
  from public, anon, authenticated;
grant execute on function public.admin_list_payment_review_queue()
  to authenticated;

-- IBAN/account details are sensitive and are returned only to an AAL2
-- platform administrator. The table itself remains closed to client roles.
create or replace function public.admin_list_payment_instruction_versions()
returns table (
  id uuid,
  beneficiary_name text,
  bank_name text,
  iban_restricted_value text,
  currency text,
  instructions text,
  active_from timestamptz,
  active_to timestamptz,
  created_by uuid,
  created_at timestamptz,
  is_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  return query
  select
    instruction_row.id,
    instruction_row.beneficiary_name,
    instruction_row.bank_name,
    instruction_row.iban_restricted_value,
    instruction_row.currency,
    instruction_row.instructions,
    instruction_row.active_from,
    instruction_row.active_to,
    instruction_row.created_by,
    instruction_row.created_at,
    (
      instruction_row.active_from <= pg_catalog.now()
      and (
        instruction_row.active_to is null
        or instruction_row.active_to > pg_catalog.now()
      )
    )
  from public.payment_instruction_versions as instruction_row
  order by instruction_row.active_from desc, instruction_row.created_at desc
  limit 20;
end;
$function$;

revoke all on function public.admin_list_payment_instruction_versions()
  from public, anon, authenticated;
grant execute on function public.admin_list_payment_instruction_versions()
  to authenticated;

-- Harden the admin writer: validate the bank data and keep instruction
-- versions non-overlapping. Changes are serialized because payment orders pin
-- the exact instruction version used at checkout.
create or replace function public.admin_save_payment_instructions(
  _beneficiary_name text,
  _bank_name text,
  _iban_restricted_value text,
  _currency text default 'TRY',
  _instructions text default null,
  _active_from timestamptz default now(),
  _active_to timestamptz default null,
  _created_by uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  effective_actor uuid;
  created_id uuid;
  normalized_iban text := pg_catalog.upper(
    pg_catalog.regexp_replace(
      pg_catalog.btrim(coalesce(_iban_restricted_value, '')),
      '[[:space:]]', '', 'g'
    )
  );
  normalized_beneficiary text := pg_catalog.btrim(coalesce(_beneficiary_name, ''));
  normalized_bank text := pg_catalog.btrim(coalesce(_bank_name, ''));
  normalized_currency text := pg_catalog.upper(pg_catalog.btrim(coalesce(_currency, '')));
  normalized_instructions text := nullif(pg_catalog.btrim(coalesce(_instructions, '')), '');
  rearranged_iban text;
  iban_remainder integer := 0;
  iban_character text;
  iban_value integer;
  iban_index integer;
begin
  if (select auth.role()) = 'service_role' then
    effective_actor := _created_by;
  elsif (select auth.role()) = 'authenticated'
        and public.has_platform_role('platform_admin') then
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

  if pg_catalog.char_length(normalized_beneficiary) not between 2 and 120
     or pg_catalog.char_length(normalized_bank) not between 2 and 120
     or normalized_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
     or normalized_currency !~ '^[A-Z]{3}$'
     or pg_catalog.char_length(coalesce(normalized_instructions, '')) > 5000
     or _active_from is null
     or (_active_to is not null and _active_to <= _active_from) then
    raise exception 'The payment instruction details are invalid.'
      using errcode = '22023';
  end if;

  -- Validate the IBAN mod-97 checksum without converting the complete
  -- alphanumeric number to a potentially overflowing integer.
  rearranged_iban := pg_catalog.substr(normalized_iban, 5)
    || pg_catalog.substr(normalized_iban, 1, 4);

  for iban_index in 1..pg_catalog.char_length(rearranged_iban) loop
    iban_character := pg_catalog.substr(rearranged_iban, iban_index, 1);

    if iban_character between '0' and '9' then
      iban_value := pg_catalog.ascii(iban_character) - pg_catalog.ascii('0');
    elsif iban_character between 'A' and 'Z' then
      iban_value := pg_catalog.ascii(iban_character) - pg_catalog.ascii('A') + 10;
    else
      raise exception 'The payment IBAN contains an invalid character.'
        using errcode = '22023';
    end if;

    if iban_value >= 10 then
      iban_remainder := pg_catalog.mod((iban_remainder * 100) + iban_value, 97);
    else
      iban_remainder := pg_catalog.mod((iban_remainder * 10) + iban_value, 97);
    end if;
  end loop;

  if iban_remainder <> 1 then
    raise exception 'The payment IBAN checksum is invalid.'
      using errcode = '22023';
  end if;

  lock table public.payment_instruction_versions in share row exclusive mode;

  -- A new version may replace the currently active version, but it may not
  -- overlap a future-scheduled version.
  if exists (
    select 1
    from public.payment_instruction_versions as existing
    where existing.active_from >= _active_from
      and (
        existing.active_to is null
        or existing.active_to > _active_from
      )
      and (
        _active_to is null
        or existing.active_from < _active_to
      )
  ) then
    raise exception 'The new payment-instruction period overlaps a scheduled version.'
      using errcode = '22023';
  end if;

  update public.payment_instruction_versions
  set active_to = _active_from
  where active_from < _active_from
    and (active_to is null or active_to > _active_from);

  insert into public.payment_instruction_versions (
    beneficiary_name, bank_name, iban_restricted_value, currency,
    instructions, active_from, active_to, created_by
  )
  values (
    normalized_beneficiary,
    normalized_bank,
    normalized_iban,
    normalized_currency,
    normalized_instructions,
    _active_from,
    _active_to,
    effective_actor
  )
  returning id into created_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment_instructions.updated',
    'payment_instruction_version',
    created_id,
    pg_catalog.jsonb_build_object(
      'currency', normalized_currency,
      'active_from', _active_from,
      'active_to', _active_to
    )
  );

  return created_id;
end;
$function$;

revoke all on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) from public, anon, authenticated;
grant execute on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) to authenticated;


-- Fail closed for money acceptance until purchased credits are actually
-- redeemable by the production job-publication path. The current publishing
-- transaction still checks legacy company_job_package_assignments; granting
-- credit_accounts alone must never be treated as completed fulfillment.
create or replace function public.admin_reconcile_payment(
  _order_id uuid,
  _submission_id uuid,
  _decision public.reconciliation_decision,
  _bank_reference_normalized text,
  _notes text default null,
  _reviewed_by uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  effective_actor uuid;
  order_row public.orders%rowtype;
  submission_row public.payment_submissions%rowtype;
begin
  if (select auth.role()) = 'service_role' then
    effective_actor := _reviewed_by;
  elsif (select auth.role()) = 'authenticated'
        and public.has_platform_role('platform_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified payment operator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null or not exists (
    select 1 from auth.users where id = effective_actor
  ) then
    raise exception 'A valid reconciliation actor is required.'
      using errcode = '22023';
  end if;

  if _decision = 'accepted' then
    raise exception 'Payment acceptance is disabled until purchased credits are connected to job-publishing entitlements.'
      using errcode = '55000';
  end if;

  if _decision is distinct from 'rejected' then
    raise exception 'The reconciliation decision is invalid.'
      using errcode = '22023';
  end if;

  if nullif(pg_catalog.btrim(coalesce(_bank_reference_normalized, '')), '') is null
     or pg_catalog.char_length(_bank_reference_normalized) > 128
     or nullif(pg_catalog.btrim(coalesce(_notes, '')), '') is null
     or pg_catalog.char_length(_notes) > 2000 then
    raise exception 'A rejection reason and bank reference are required.'
      using errcode = '22023';
  end if;

  select * into order_row
  from public.orders
  where id = _order_id
  for update;

  select * into submission_row
  from public.payment_submissions
  where id = _submission_id and order_id = _order_id
  for update;

  if order_row.id is null
     or submission_row.id is null
     or order_row.status <> 'payment_under_review'
     or submission_row.status <> 'under_review'
  then
    raise exception 'The payment is not available for reconciliation.'
      using errcode = '22023';
  end if;

  insert into public.payment_reconciliations (
    order_id, submission_id, reviewed_by, decision,
    bank_reference_normalized, notes
  )
  values (
    _order_id, _submission_id, effective_actor, _decision,
    pg_catalog.upper(pg_catalog.btrim(_bank_reference_normalized)),
    nullif(pg_catalog.btrim(_notes), '')
  );

  update public.orders set status = 'rejected' where id = _order_id;
  update public.payment_submissions set status = 'rejected'
  where id = _submission_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment.reconciled',
    'order',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'submission_id', _submission_id
    )
  );

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.payment_reconciled',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'company_id', order_row.company_id
    )
  );
end;
$function$;

revoke all on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) to authenticated;

commit;

     or normalized_currency !~ '^[A-Z]{3}

  -- A new version may replace the currently active version, but it may not
  -- overlap a future-scheduled version.
  if exists (
    select 1
    from public.payment_instruction_versions as existing
    where existing.active_from >= _active_from
      and (
        existing.active_to is null
        or existing.active_to > _active_from
      )
      and (
        _active_to is null
        or existing.active_from < _active_to
      )
  ) then
    raise exception 'The new payment-instruction period overlaps a scheduled version.'
      using errcode = '22023';
  end if;

  update public.payment_instruction_versions
  set active_to = _active_from
  where active_from < _active_from
    and (active_to is null or active_to > _active_from);

  insert into public.payment_instruction_versions (
    beneficiary_name, bank_name, iban_restricted_value, currency,
    instructions, active_from, active_to, created_by
  )
  values (
    normalized_beneficiary,
    normalized_bank,
    normalized_iban,
    normalized_currency,
    normalized_instructions,
    _active_from,
    _active_to,
    effective_actor
  )
  returning id into created_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment_instructions.updated',
    'payment_instruction_version',
    created_id,
    pg_catalog.jsonb_build_object(
      'currency', normalized_currency,
      'active_from', _active_from,
      'active_to', _active_to
    )
  );

  return created_id;
end;
$function$;

revoke all on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) from public, anon, authenticated;
grant execute on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) to authenticated;


-- Fail closed for money acceptance until purchased credits are actually
-- redeemable by the production job-publication path. The current publishing
-- transaction still checks legacy company_job_package_assignments; granting
-- credit_accounts alone must never be treated as completed fulfillment.
create or replace function public.admin_reconcile_payment(
  _order_id uuid,
  _submission_id uuid,
  _decision public.reconciliation_decision,
  _bank_reference_normalized text,
  _notes text default null,
  _reviewed_by uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  effective_actor uuid;
  order_row public.orders%rowtype;
  submission_row public.payment_submissions%rowtype;
begin
  if (select auth.role()) = 'service_role' then
    effective_actor := _reviewed_by;
  elsif (select auth.role()) = 'authenticated'
        and public.has_platform_role('platform_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified payment operator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null or not exists (
    select 1 from auth.users where id = effective_actor
  ) then
    raise exception 'A valid reconciliation actor is required.'
      using errcode = '22023';
  end if;

  if _decision = 'accepted' then
    raise exception 'Payment acceptance is disabled until purchased credits are connected to job-publishing entitlements.'
      using errcode = '55000';
  end if;

  if _decision is distinct from 'rejected' then
    raise exception 'The reconciliation decision is invalid.'
      using errcode = '22023';
  end if;

  if nullif(pg_catalog.btrim(coalesce(_bank_reference_normalized, '')), '') is null
     or pg_catalog.char_length(_bank_reference_normalized) > 128
     or nullif(pg_catalog.btrim(coalesce(_notes, '')), '') is null
     or pg_catalog.char_length(_notes) > 2000 then
    raise exception 'A rejection reason and bank reference are required.'
      using errcode = '22023';
  end if;

  select * into order_row
  from public.orders
  where id = _order_id
  for update;

  select * into submission_row
  from public.payment_submissions
  where id = _submission_id and order_id = _order_id
  for update;

  if order_row.id is null
     or submission_row.id is null
     or order_row.status <> 'payment_under_review'
     or submission_row.status <> 'under_review'
  then
    raise exception 'The payment is not available for reconciliation.'
      using errcode = '22023';
  end if;

  insert into public.payment_reconciliations (
    order_id, submission_id, reviewed_by, decision,
    bank_reference_normalized, notes
  )
  values (
    _order_id, _submission_id, effective_actor, _decision,
    pg_catalog.upper(pg_catalog.btrim(_bank_reference_normalized)),
    nullif(pg_catalog.btrim(_notes), '')
  );

  update public.orders set status = 'rejected' where id = _order_id;
  update public.payment_submissions set status = 'rejected'
  where id = _submission_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment.reconciled',
    'order',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'submission_id', _submission_id
    )
  );

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.payment_reconciled',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'company_id', order_row.company_id
    )
  );
end;
$function$;

revoke all on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) to authenticated;

commit;

     or pg_catalog.char_length(coalesce(normalized_instructions, '')) > 5000
     or _active_from is null
     or (_active_to is not null and _active_to <= _active_from) then
    raise exception 'The payment instruction details are invalid.'
      using errcode = '22023';
  end if;

  -- ISO 13616 MOD-97 checksum. Expand letters to 10–35 and reduce digit by
  -- digit so no floating-point or oversized-integer conversion is involved.
  rearranged_iban := pg_catalog.substr(normalized_iban, 5)
    || pg_catalog.substr(normalized_iban, 1, 4);
  for iban_index in 1..pg_catalog.char_length(rearranged_iban) loop
    iban_character := pg_catalog.substr(rearranged_iban, iban_index, 1);
    if iban_character between 'A' and 'Z' then
      iban_value := pg_catalog.ascii(iban_character) - 55;
      iban_remainder := pg_catalog.mod(iban_remainder * 100 + iban_value, 97);
    else
      iban_remainder := pg_catalog.mod(
        iban_remainder * 10 + iban_character::integer,
        97
      );
    end if;
  end loop;

  if iban_remainder <> 1 then
    raise exception 'The IBAN checksum is invalid.'
      using errcode = '22023';
  end if;

  lock table public.payment_instruction_versions in share row exclusive mode;

  -- A new version may replace the currently active version, but it may not
  -- overlap a future-scheduled version.
  if exists (
    select 1
    from public.payment_instruction_versions as existing
    where existing.active_from >= _active_from
      and (
        existing.active_to is null
        or existing.active_to > _active_from
      )
      and (
        _active_to is null
        or existing.active_from < _active_to
      )
  ) then
    raise exception 'The new payment-instruction period overlaps a scheduled version.'
      using errcode = '22023';
  end if;

  update public.payment_instruction_versions
  set active_to = _active_from
  where active_from < _active_from
    and (active_to is null or active_to > _active_from);

  insert into public.payment_instruction_versions (
    beneficiary_name, bank_name, iban_restricted_value, currency,
    instructions, active_from, active_to, created_by
  )
  values (
    normalized_beneficiary,
    normalized_bank,
    normalized_iban,
    normalized_currency,
    normalized_instructions,
    _active_from,
    _active_to,
    effective_actor
  )
  returning id into created_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment_instructions.updated',
    'payment_instruction_version',
    created_id,
    pg_catalog.jsonb_build_object(
      'currency', normalized_currency,
      'active_from', _active_from,
      'active_to', _active_to
    )
  );

  return created_id;
end;
$function$;

revoke all on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) from public, anon, authenticated;
grant execute on function public.admin_save_payment_instructions(
  text, text, text, text, text, timestamptz, timestamptz, uuid
) to authenticated;


-- Fail closed for money acceptance until purchased credits are actually
-- redeemable by the production job-publication path. The current publishing
-- transaction still checks legacy company_job_package_assignments; granting
-- credit_accounts alone must never be treated as completed fulfillment.
create or replace function public.admin_reconcile_payment(
  _order_id uuid,
  _submission_id uuid,
  _decision public.reconciliation_decision,
  _bank_reference_normalized text,
  _notes text default null,
  _reviewed_by uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  effective_actor uuid;
  order_row public.orders%rowtype;
  submission_row public.payment_submissions%rowtype;
begin
  if (select auth.role()) = 'service_role' then
    effective_actor := _reviewed_by;
  elsif (select auth.role()) = 'authenticated'
        and public.has_platform_role('platform_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified payment operator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null or not exists (
    select 1 from auth.users where id = effective_actor
  ) then
    raise exception 'A valid reconciliation actor is required.'
      using errcode = '22023';
  end if;

  if _decision = 'accepted' then
    raise exception 'Payment acceptance is disabled until purchased credits are connected to job-publishing entitlements.'
      using errcode = '55000';
  end if;

  if _decision is distinct from 'rejected' then
    raise exception 'The reconciliation decision is invalid.'
      using errcode = '22023';
  end if;

  if nullif(pg_catalog.btrim(coalesce(_bank_reference_normalized, '')), '') is null
     or pg_catalog.char_length(_bank_reference_normalized) > 128
     or nullif(pg_catalog.btrim(coalesce(_notes, '')), '') is null
     or pg_catalog.char_length(_notes) > 2000 then
    raise exception 'A rejection reason and bank reference are required.'
      using errcode = '22023';
  end if;

  select * into order_row
  from public.orders
  where id = _order_id
  for update;

  select * into submission_row
  from public.payment_submissions
  where id = _submission_id and order_id = _order_id
  for update;

  if order_row.id is null
     or submission_row.id is null
     or order_row.status <> 'payment_under_review'
     or submission_row.status <> 'under_review'
  then
    raise exception 'The payment is not available for reconciliation.'
      using errcode = '22023';
  end if;

  insert into public.payment_reconciliations (
    order_id, submission_id, reviewed_by, decision,
    bank_reference_normalized, notes
  )
  values (
    _order_id, _submission_id, effective_actor, _decision,
    pg_catalog.upper(pg_catalog.btrim(_bank_reference_normalized)),
    nullif(pg_catalog.btrim(_notes), '')
  );

  update public.orders set status = 'rejected' where id = _order_id;
  update public.payment_submissions set status = 'rejected'
  where id = _submission_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    effective_actor,
    'payment.reconciled',
    'order',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'submission_id', _submission_id
    )
  );

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.payment_reconciled',
    _order_id,
    pg_catalog.jsonb_build_object(
      'decision', _decision,
      'company_id', order_row.company_id
    )
  );
end;
$function$;

revoke all on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.admin_reconcile_payment(
  uuid, uuid, public.reconciliation_decision, text, text, uuid
) to authenticated;

commit;
