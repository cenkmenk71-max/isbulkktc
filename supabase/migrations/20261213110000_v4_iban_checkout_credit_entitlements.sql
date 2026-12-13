-- Complete the bank-transfer checkout security boundary and connect paid
-- listing credits to the existing job-publication lifecycle.
begin;

create or replace function public.is_valid_iban(_iban text)
returns boolean
language plpgsql
immutable
strict
security invoker
set search_path = ''
as $$
declare
  normalized text := upper(regexp_replace(btrim(_iban), '[[:space:]]', '', 'g'));
  rearranged text;
  remainder integer := 0;
  digit_value integer;
  character_value text;
  index_value integer;
begin
  if char_length(normalized) < 15
     or char_length(normalized) > 34
     or normalized !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]+$'
  then
    return false;
  end if;

  rearranged := substr(normalized, 5) || substr(normalized, 1, 4);
  for index_value in 1..char_length(rearranged) loop
    character_value := substr(rearranged, index_value, 1);
    if character_value between '0' and '9' then
      digit_value := ascii(character_value) - 48;
      remainder := (remainder * 10 + digit_value) % 97;
    else
      digit_value := ascii(character_value) - 55;
      remainder := (remainder * 100 + digit_value) % 97;
    end if;
  end loop;

  return remainder = 1;
end;
$$;

revoke all on function public.is_valid_iban(text) from public, anon, authenticated;
grant execute on function public.is_valid_iban(text) to authenticated;

-- Payment instructions are deliberately TRY-only while the live price catalogue
-- is denominated in TRY. This prevents a valid plan price from being re-labelled
-- as another currency by configuration.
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
as $$
declare
  actor_id uuid := auth.uid();
  effective_actor uuid;
  created_id uuid;
  normalized_iban text := upper(regexp_replace(btrim(coalesce(_iban_restricted_value, '')), '[[:space:]]', '', 'g'));
  latest_active_from timestamptz;
begin
  if auth.role() = 'service_role' then
    effective_actor := _created_by;
  elsif auth.role() = 'authenticated'
        and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
        and public.has_platform_role('platform_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null
     or not exists (select 1 from auth.users where id = effective_actor)
     or nullif(btrim(_beneficiary_name), '') is null
     or char_length(btrim(_beneficiary_name)) > 120
     or nullif(btrim(_bank_name), '') is null
     or char_length(btrim(_bank_name)) > 120
     or _currency is distinct from 'TRY'
     or char_length(coalesce(_instructions, '')) > 5000
     or not public.is_valid_iban(normalized_iban)
     or _active_from is null
     or _active_from < now() - interval '1 minute'
     or (_active_to is not null and _active_to <= _active_from)
  then
    raise exception 'The payment instructions are invalid.'
      using errcode = '22023';
  end if;

  -- Serialize schedule changes and require append-only activation versions.
  perform pg_catalog.pg_advisory_xact_lock(813241, 1);
  select max(active_from) into latest_active_from
  from public.payment_instruction_versions;

  if latest_active_from is not null and _active_from <= latest_active_from then
    raise exception 'A new payment-instruction version must start after all existing versions.'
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
    btrim(_beneficiary_name), btrim(_bank_name), normalized_iban,
    'TRY', nullif(btrim(_instructions), ''), _active_from, _active_to,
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
    jsonb_build_object('currency', 'TRY', 'iban_country', left(normalized_iban, 2))
  );

  return created_id;
end;
$$;

revoke all on function public.admin_save_payment_instructions(text, text, text, text, text, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_save_payment_instructions(text, text, text, text, text, timestamptz, timestamptz, uuid)
  to authenticated, service_role;

-- A submitted transfer must match the server-calculated order total and currency.
-- Client-provided amounts remain in the transport signature for compatibility,
-- but cannot be used to underpay or overpay an order unnoticed.
create or replace function public.create_order(
  _company_id uuid,
  _listing_plan_code text,
  _duration_days integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  plan_row record;
  instruction_row public.payment_instruction_versions%rowtype;
  price_minor integer;
  created_id uuid;
  existing_order_id uuid;
begin
  if auth.role() <> 'authenticated'
     or actor_id is null
     or not public.is_active_company_member(
       _company_id,
       array['owner', 'recruiter', 'billing']::public.company_role[]
     )
     or not exists (
       select 1
       from public.companies as company_row
       where company_row.id = _company_id
         and company_row.verification_status = 'verified'
     )
     or _duration_days is null
     or _duration_days not in (1, 7, 30)
  then
    raise exception 'An authorized active company member and a supported duration are required.'
      using errcode = '42501';
  end if;

  -- Serialize order creation for the company. A double click or retry for
  -- the same package and duration returns the still-active order instead of
  -- producing duplicate transfer references and payable orders.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(_company_id::text, 813241)
  );

  select id into existing_order_id
  from public.orders
  where company_id = _company_id
    and package_snapshot ->> 'plan_code' = _listing_plan_code
    and package_snapshot ->> 'duration_days' = _duration_days::text
    and (
      (status = 'awaiting_transfer' and expires_at > now())
      or status in ('payment_submitted', 'payment_under_review')
    )
  order by created_at desc, id desc
  limit 1
  for update;

  if found then
    return existing_order_id;
  end if;

  select code, name, listing_count, price_1, price_7, price_30
  into plan_row
  from public.listing_plans
  where code = _listing_plan_code
    and audience = 'employer'
    and is_active;

  if not found or plan_row.listing_count is null then
    raise exception 'The selected listing plan is unavailable.'
      using errcode = '22023';
  end if;

  price_minor := case _duration_days
    when 1 then plan_row.price_1
    when 7 then plan_row.price_7
    else plan_row.price_30
  end;
  if price_minor is null or price_minor <= 0 then
    raise exception 'The selected listing plan has no payable price.'
      using errcode = '22023';
  end if;

  select *
  into instruction_row
  from public.payment_instruction_versions
  where active_from <= now()
    and (active_to is null or active_to > now())
  order by active_from desc, created_at desc
  limit 1
  for share;

  if not found
     or instruction_row.currency is distinct from 'TRY'
     or not public.is_valid_iban(instruction_row.iban_restricted_value)
  then
    raise exception 'Valid TRY bank instructions with a valid IBAN are not configured.'
      using errcode = '55000';
  end if;

  insert into public.orders (
    company_id, total_minor, currency, reference_code, package_snapshot,
    payment_instructions_version_id, expires_at
  )
  values (
    _company_id,
    price_minor,
    instruction_row.currency,
    'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
    jsonb_build_object(
      'plan_code', plan_row.code,
      'name', plan_row.name,
      'job_credits', plan_row.listing_count,
      'duration_days', _duration_days,
      'total_minor', price_minor,
      'currency', instruction_row.currency
    ),
    instruction_row.id,
    now() + interval '48 hours'
  )
  returning id into created_id;

  insert into public.credit_accounts (company_id)
  values (_company_id)
  on conflict (company_id) do nothing;

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.order_created',
    created_id,
    jsonb_build_object('company_id', _company_id, 'status', 'awaiting_transfer')
  );

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    actor_id,
    'billing.order_created',
    'order',
    created_id,
    jsonb_build_object('company_id', _company_id, 'plan_code', plan_row.code)
  );

  return created_id;
end;
$$;

create or replace function public.submit_payment(
  _order_id uuid,
  _sender_name text,
  _transfer_reference text,
  _amount_minor integer,
  _currency text,
  _transferred_at timestamptz,
  _receipt_storage_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  order_row public.orders%rowtype;
  created_id uuid;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'A verified company session is required.'
      using errcode = '42501';
  end if;

  select *
  into order_row
  from public.orders
  where id = _order_id
  for update;

  if not found
     or not public.is_active_company_member(
       order_row.company_id,
       array['owner', 'recruiter', 'billing']::public.company_role[]
     )
     or order_row.status <> 'awaiting_transfer'
     or order_row.expires_at <= now()
     or _currency <> order_row.currency
     or _amount_minor <> order_row.total_minor
     or nullif(btrim(_sender_name), '') is null
     or char_length(btrim(_sender_name)) > 120
     or nullif(btrim(_transfer_reference), '') is null
     or char_length(btrim(_transfer_reference)) > 128
     or _transferred_at is null
     or _transferred_at > now() + interval '5 minutes'
     or _receipt_storage_path is not null
  then
    raise exception 'The order cannot accept this payment submission.'
      using errcode = '42501';
  end if;

  insert into public.payment_submissions (
    order_id, submitted_by, sender_name, transfer_reference, amount_minor,
    currency, transferred_at
  )
  values (
    _order_id, actor_id, btrim(_sender_name), btrim(_transfer_reference),
    _amount_minor, _currency, _transferred_at
  )
  returning id into created_id;

  update public.orders
  set status = 'payment_submitted'
  where id = _order_id;

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.payment_submitted',
    _order_id,
    jsonb_build_object('submission_id', created_id, 'company_id', order_row.company_id)
  );

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    actor_id,
    'billing.payment_submitted',
    'order',
    _order_id,
    jsonb_build_object('submission_id', created_id)
  );

  return created_id;
end;
$$;

revoke all on function public.submit_payment(uuid, text, text, integer, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.submit_payment(uuid, text, text, integer, text, timestamptz, text)
  to authenticated;

create or replace function public.review_payment_submission(
  _order_id uuid,
  _submission_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if auth.role() <> 'authenticated'
     or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
     or not public.has_platform_role('platform_admin')
  then
    raise exception 'An MFA-verified payment operator is required.'
      using errcode = '42501';
  end if;

  update public.orders
  set status = 'payment_under_review'
  where id = _order_id and status = 'payment_submitted';

  if not found then
    raise exception 'The order is not awaiting payment review.'
      using errcode = '22023';
  end if;

  update public.payment_submissions
  set status = 'under_review'
  where id = _submission_id
    and order_id = _order_id
    and status = 'submitted';

  if not found then
    raise exception 'The payment submission is not awaiting review.'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id)
  values (actor_id, 'payment.review_started', 'order', _order_id);
end;
$$;

revoke all on function public.review_payment_submission(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.review_payment_submission(uuid, uuid)
  to authenticated;

alter table public.payment_reconciliations
  alter column bank_reference_normalized drop not null;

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
as $$
declare
  actor_id uuid := auth.uid();
  effective_actor uuid;
  order_row public.orders%rowtype;
  submission_row public.payment_submissions%rowtype;
  credit_count integer;
begin
  if auth.role() = 'service_role' then
    effective_actor := _reviewed_by;
  elsif auth.role() = 'authenticated'
        and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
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

  if (_decision = 'accepted' and nullif(upper(btrim(_bank_reference_normalized)), '') is null)
     or (_bank_reference_normalized is not null and char_length(btrim(_bank_reference_normalized)) > 128)
     or (_decision = 'rejected' and nullif(btrim(_notes), '') is null)
  then
    raise exception 'An accepted payment requires a bank reference; rejected payments require a reason.'
      using errcode = '22023';
  end if;

  if _decision = 'accepted'
     and (
       submission_row.amount_minor <> order_row.total_minor
       or submission_row.currency <> order_row.currency
     )
  then
    raise exception 'The submitted transfer does not match the order amount and currency.'
      using errcode = '22023';
  end if;

  insert into public.payment_reconciliations (
    order_id, submission_id, reviewed_by, decision,
    bank_reference_normalized, notes
  )
  values (
    _order_id, _submission_id, effective_actor, _decision,
    nullif(upper(btrim(_bank_reference_normalized)), ''), nullif(btrim(_notes), '')
  );

  if _decision = 'accepted' then
    credit_count := (order_row.package_snapshot ->> 'job_credits')::integer;
    if credit_count <= 0 then
      raise exception 'The order package has invalid credit quantity.'
        using errcode = '23514';
    end if;

    insert into public.credit_accounts (company_id, available_balance)
    values (order_row.company_id, credit_count)
    on conflict (company_id)
    do update set available_balance =
      public.credit_accounts.available_balance + excluded.available_balance;

    insert into public.credit_ledger_entries (
      company_id, order_id, entry_type, quantity_delta,
      idempotency_key, actor_id, reason
    )
    values (
      order_row.company_id, _order_id, 'purchase_grant', credit_count,
      'purchase:' || _order_id::text, effective_actor, 'Verified bank payment'
    );

    update public.orders set status = 'paid' where id = _order_id;
    update public.payment_submissions set status = 'accepted'
    where id = _submission_id;
  else
    update public.orders set status = 'rejected' where id = _order_id;
    update public.payment_submissions set status = 'rejected'
    where id = _submission_id;
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    effective_actor,
    'payment.reconciled',
    'order',
    _order_id,
    jsonb_build_object('decision', _decision, 'submission_id', _submission_id)
  );

  insert into public.outbox_events (event_type, aggregate_id, payload_minimal)
  values (
    'billing.payment_reconciled',
    _order_id,
    jsonb_build_object('decision', _decision, 'company_id', order_row.company_id)
  );
end;
$$;

revoke all on function public.admin_reconcile_payment(uuid, uuid, public.reconciliation_decision, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_reconcile_payment(uuid, uuid, public.reconciliation_decision, text, text, uuid)
  to authenticated, service_role;

create or replace function public.adjust_credit_balance(
  _company_id uuid,
  _quantity_delta integer,
  _entry_type public.credit_entry_type,
  _idempotency_key text,
  _reason text,
  _actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  effective_actor uuid;
begin
  if auth.role() = 'service_role' then
    effective_actor := _actor_id;
  elsif auth.role() = 'authenticated'
        and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
        and public.has_platform_role('billing_admin') then
    effective_actor := actor_id;
  else
    raise exception 'An MFA-verified billing administrator is required.'
      using errcode = '42501';
  end if;

  if effective_actor is null
     or _quantity_delta = 0
     or _entry_type not in ('manual_adjustment', 'reversal', 'expiry')
     or nullif(btrim(_reason), '') is null
     or not exists (select 1 from auth.users where id = effective_actor)
  then
    raise exception 'The credit adjustment is invalid.'
      using errcode = '22023';
  end if;

  insert into public.credit_accounts (company_id)
  values (_company_id)
  on conflict (company_id) do nothing;

  update public.credit_accounts
  set available_balance = available_balance + _quantity_delta
  where company_id = _company_id
    and available_balance + _quantity_delta >= 0;

  if not found then
    raise exception 'The adjustment would make the credit balance negative.'
      using errcode = '23514';
  end if;

  insert into public.credit_ledger_entries (
    company_id, entry_type, quantity_delta, idempotency_key, actor_id, reason
  )
  values (
    _company_id, _entry_type, _quantity_delta, btrim(_idempotency_key),
    effective_actor, btrim(_reason)
  );

  insert into public.audit_logs (actor_id, action, resource_type, metadata_redacted)
  values (
    effective_actor,
    'credit.balance_adjusted',
    'credit_account',
    jsonb_build_object('company_id', _company_id, 'entry_type', _entry_type)
  );
end;
$$;

revoke all on function public.adjust_credit_balance(uuid, integer, public.credit_entry_type, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.adjust_credit_balance(uuid, integer, public.credit_entry_type, text, text, uuid)
  to authenticated, service_role;

-- The existing legacy package assignment remains authoritative for companies
-- that still have one. Companies without a legacy assignment can publish using
-- credits granted by an accepted bank-transfer order. One job publication
-- consumes exactly one immutable ledger credit in the same transaction.
create or replace function public.publish_approved_job(_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_job public.jobs%rowtype;
  v_assignment public.company_job_package_assignments%rowtype;
  v_company public.companies%rowtype;
  v_credit_account public.credit_accounts%rowtype;
  v_credit_order public.orders%rowtype;
  v_active_jobs integer;
  v_duration_days integer;
  v_assignment_id uuid;
  v_credit_order_id uuid;
  v_now timestamptz := pg_catalog.now();
  v_notif_id uuid;
  v_use_legacy_assignment boolean := false;
begin
  if v_actor is null
     or not exists (
       select 1 from public.profiles as p
       where p.id = v_actor and p.status = 'active'
     ) then
    raise exception 'An active authenticated account is required.'
      using errcode = '42501';
  end if;

  select j.* into v_job
  from public.jobs as j
  where j.id = _job_id
  for update;

  if not found
     or not public.is_active_company_member(
       v_job.company_id,
       array['owner', 'recruiter']::public.company_role[]
     ) then
    raise exception 'The job is not available to this company member.'
      using errcode = '42501';
  end if;

  if v_job.status <> 'approved' then
    raise exception 'Only an approved job can be published.'
      using errcode = '22023';
  end if;

  select c.* into v_company
  from public.companies as c
  where c.id = v_job.company_id
  for update;

  if not found or v_company.verification_status <> 'verified' then
    raise exception 'The company must be verified to publish a job.'
      using errcode = '42501';
  end if;

  select a.* into v_assignment
  from public.company_job_package_assignments as a
  join public.job_packages as p on p.id = a.package_id and p.is_active
  where a.company_id = v_job.company_id
    and a.revoked_at is null
    and a.starts_at <= v_now
    and (a.expires_at is null or a.expires_at > v_now)
  for update of a, p;

  if found then
    select pg_catalog.count(*)::integer into v_active_jobs
    from public.jobs as j
    where j.company_id = v_job.company_id
      and j.status = 'published'
      and j.published_at <= v_now
      and j.expires_at > v_now;

    if v_active_jobs < v_assignment.max_active_jobs_snapshot then
      v_use_legacy_assignment := true;
      v_assignment_id := v_assignment.id;
      v_duration_days := v_assignment.job_duration_days_snapshot;
    end if;
  end if;

  if not v_use_legacy_assignment then
    -- Lock the originating paid order before the aggregate credit-account row.
    -- Payment reconciliation uses the same order -> account lock order, avoiding
    -- a publication/reconciliation deadlock when both act on one company.
    select o.* into v_credit_order
    from public.orders as o
    where o.company_id = v_job.company_id
      and o.status = 'paid'
      and coalesce((
        select pg_catalog.sum(entry.quantity_delta)
        from public.credit_ledger_entries as entry
        where entry.order_id = o.id
      ), 0) > 0
    order by o.created_at asc, o.id asc
    limit 1
    for update of o;

    if not found then
      raise exception 'The company credit balance has no unconsumed paid-order credit.'
        using errcode = '23514';
    end if;

    select * into v_credit_account
    from public.credit_accounts
    where company_id = v_job.company_id
    for update;

    if not found or v_credit_account.available_balance <= 0 then
      raise exception 'An active package or available listing credit is required.'
        using errcode = 'P0001';
    end if;

    v_duration_days := nullif(v_credit_order.package_snapshot ->> 'duration_days', '')::integer;
    if v_duration_days is null or v_duration_days not in (1, 7, 30) then
      raise exception 'The paid order has an invalid listing duration snapshot.'
        using errcode = '23514';
    end if;

    update public.credit_accounts
    set available_balance = available_balance - 1
    where company_id = v_job.company_id
      and available_balance > 0;
    if not found then
      raise exception 'The company has no available listing credit.'
        using errcode = '23514';
    end if;

    v_credit_order_id := v_credit_order.id;

    insert into public.credit_ledger_entries (
      company_id, order_id, job_id, entry_type, quantity_delta,
      idempotency_key, actor_id, reason
    )
    values (
      v_job.company_id, v_credit_order_id, _job_id, 'job_consume', -1,
      'job-publish:' || _job_id::text, v_actor, 'Published job using paid listing credit'
    );
  end if;

  update public.jobs
  set status = 'published',
      published_at = v_now,
      expires_at = v_now + pg_catalog.make_interval(days => v_duration_days)
  where id = _job_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'job.published', 'job', _job_id,
    pg_catalog.jsonb_build_object(
      'company_id', v_job.company_id,
      'package_assignment_id', v_assignment_id,
      'credit_order_id', v_credit_order_id,
      'duration_days', v_duration_days
    )
  );

  for v_notif_id in
    insert into public.job_match_notifications (
      user_id, job_id, match_score
    )
    select cp.user_id, _job_id, 100
    from public.candidate_profiles as cp
    join public.profiles as p on p.id = cp.user_id
    where cp.visibility = 'public'
      and p.status = 'active'
      and exists (
        select 1
        from pg_catalog.unnest(cp.skills) as skill
        where v_job.title ilike '%' || skill || '%'
           or v_job.summary ilike '%' || skill || '%'
      )
    returning id
  loop
    insert into public.job_match_email_outbox (
      notification_id
    ) values (
      v_notif_id
    );
  end loop;
end;
$$;

revoke all on function public.publish_approved_job(uuid)
  from public, anon, authenticated;
grant execute on function public.publish_approved_job(uuid)
  to authenticated;

-- Restrict the new credit path to paid orders, and enforce that company-visible
-- balance and per-order ledger remain consistent on each publication.

-- Expose only whether checkout is configured; never expose the IBAN itself to
-- unauthenticated or company users before an order has been created.
create or replace function public.is_bank_transfer_checkout_available()
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select exists (
    select 1
    from public.payment_instruction_versions
    where active_from <= pg_catalog.now()
      and (active_to is null or active_to > pg_catalog.now())
      and currency = 'TRY'
      and public.is_valid_iban(iban_restricted_value)
  );
$;

revoke all on function public.is_bank_transfer_checkout_available() from public;
grant execute on function public.is_bank_transfer_checkout_available() to anon, authenticated;

commit;
