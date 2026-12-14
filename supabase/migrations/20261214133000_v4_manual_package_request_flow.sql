begin;

-- Align the operational package identifiers with the public managed catalogue.
-- Package ids are unchanged, so existing company assignments and payment rows
-- keep their foreign-key relationships. Abort rather than collide with a code
-- that an administrator may already have created under the new spelling.
do $migration$
begin
  if (exists (select 1 from public.job_packages where code = 'single-listing')
      and exists (select 1 from public.job_packages where code = 'tek-ilan'))
     or (exists (select 1 from public.job_packages where code = 'growth')
      and exists (select 1 from public.job_packages where code = 'buyume'))
     or (exists (select 1 from public.job_packages where code = 'professional')
      and exists (select 1 from public.job_packages where code = 'profesyonel'))
     or (exists (select 1 from public.job_packages where code = 'enterprise')
      and exists (select 1 from public.job_packages where code = 'kurumsal')) then
    raise exception 'Conflicting job package codes exist; reconcile package rows before this migration.';
  end if;
end;
$migration$;

update public.job_packages
set code = case code
  when 'single-listing' then 'tek-ilan'
  when 'growth' then 'buyume'
  when 'professional' then 'profesyonel'
  when 'enterprise' then 'kurumsal'
  else code
end
where code in ('single-listing', 'growth', 'professional', 'enterprise');

-- Ensure a fresh/empty environment has the same operational package catalogue.
-- Existing production package rows are kept untouched because their UUIDs and
-- names may already be referenced by active company assignments.
insert into public.job_packages (
  code, display_name, description, max_active_jobs, job_duration_days, is_active
)
values
  ('tek-ilan', 'Tek İlan Paketi', 'Bir açık pozisyon için ilan paketi.', 1, 30, true),
  ('buyume', 'Büyüme Paketi', 'Aynı anda üç açık pozisyona kadar ilan paketi.', 3, 30, true),
  ('profesyonel', 'Profesyonel Paket', 'Aynı anda beş açık pozisyona kadar ilan paketi.', 5, 30, true),
  ('kurumsal', 'Kurumsal Çözüm', 'Özel kapsamlı kurumsal ilan paketi.', 20, 60, true)
on conflict (code) do nothing;

-- Keep the existing manual WhatsApp/email payment channel, but make every
-- package request traceable and preserve the exact entitlement terms selected.
alter table public.payment_confirmations
  add column request_reference text,
  add column requested_by uuid references auth.users (id) on delete set null,
  add column duration_days integer,
  add column package_code_snapshot text,
  add column package_name_snapshot text,
  add column max_active_jobs_snapshot integer,
  add column status text,
  add column reviewed_by uuid references auth.users (id) on delete restrict,
  add column reviewed_at timestamptz,
  add column bank_reference_normalized text,
  add column review_note text;

update public.payment_confirmations as payment
set
  request_reference = 'IBK-LEGACY-' || pg_catalog.upper(
    pg_catalog.substr(pg_catalog.replace(payment.id::text, '-', ''), 1, 12)
  ),
  duration_days = case when package_row.job_duration_days between 1 and 365 then package_row.job_duration_days else 30 end,
  package_code_snapshot = package_row.code,
  package_name_snapshot = package_row.display_name,
  max_active_jobs_snapshot = package_row.max_active_jobs,
  status = 'pending'
from public.job_packages as package_row
where package_row.id = payment.package_id;

alter table public.payment_confirmations
  alter column request_reference set not null,
  alter column duration_days set default 30,
  alter column duration_days set not null,
  alter column package_code_snapshot set not null,
  alter column package_name_snapshot set not null,
  alter column max_active_jobs_snapshot set not null,
  alter column status set default 'pending',
  alter column status set not null,
  add constraint payment_confirmations_duration_days_check
    check (duration_days between 1 and 365),
  add constraint payment_confirmations_status_check
    check (status in ('pending', 'confirmed', 'rejected')),
  add constraint payment_confirmations_snapshot_capacity_check
    check (max_active_jobs_snapshot between 1 and 1000),
  add constraint payment_confirmations_review_state_check
    check (
      (status = 'pending' and reviewed_by is null and reviewed_at is null)
      or (status in ('confirmed', 'rejected') and reviewed_by is not null and reviewed_at is not null)
    ),
  add constraint payment_confirmations_rejection_note_check
    check (status <> 'rejected' or nullif(pg_catalog.btrim(review_note), '') is not null);

create unique index payment_confirmations_request_reference_uidx
  on public.payment_confirmations (request_reference);
create unique index payment_confirmations_bank_reference_uidx
  on public.payment_confirmations (bank_reference_normalized)
  where status = 'confirmed' and bank_reference_normalized is not null;
create index payment_confirmations_status_requested_idx
  on public.payment_confirmations (status, requested_at desc);
create index payment_confirmations_company_status_idx
  on public.payment_confirmations (company_id, status, requested_at desc);
create index payment_confirmations_requested_by_idx
  on public.payment_confirmations (requested_by);
create index payment_confirmations_reviewed_by_idx
  on public.payment_confirmations (reviewed_by);

-- The public package catalogue and the internal entitlement catalogue must use
-- the same codes. Seed only missing display/price rows; an operator's managed
-- prices and descriptions are never overwritten.
insert into public.listing_plans (
  code, audience, name, blurb, features, color, listing_count,
  price_1, price_7, price_30, is_active, sort_order
) values
  (
    'tek-ilan', 'TEK AÇIK POZİSYON', 'Tek İlan',
    'Bir açık pozisyon için ilan paketi.',
    array['1 ilan hakkı', 'İlan başına 1, 7 veya 30 gün'],
    '#4b8066', 1, 290, 690, 1290, true, 10
  ),
  (
    'buyume', 'BİRDEN FAZLA POZİSYON', 'Büyüme',
    'Aynı anda en fazla üç açık pozisyon.',
    array['3 ilan hakkı', 'İlan başına 1, 7 veya 30 gün'],
    '#c6a46a', 3, 590, 1390, 2790, true, 20
  ),
  (
    'profesyonel', 'DÜZENLİ İŞE ALIM', 'Profesyonel',
    'Aynı anda en fazla beş açık pozisyon.',
    array['5 ilan hakkı', 'İlan başına 1, 7 veya 30 gün'],
    '#326c54', 5, 890, 2090, 3990, true, 30
  ),
  (
    'kurumsal', 'KURUMSAL İŞE ALIM', 'Kurumsal',
    'Kapsam ve fiyat yazılı teklifle belirlenir.',
    array['Özel ilan kapasitesi', 'Yazılı teklif'],
    '#9cbba7', null, 0, 0, 0, true, 40
  )
on conflict (code) do nothing;

-- Requests are written only through the authenticated, company-scoped RPC.
-- The browser never supplies a price: PostgreSQL reads the active managed
-- public price for the selected duration and snapshots the entitlement limit.
revoke insert, update, delete on table public.payment_confirmations
  from public, anon, authenticated;
grant select on table public.payment_confirmations to authenticated;

drop function public.create_payment_confirmation(uuid, uuid, integer, text, text);

create function public.create_payment_confirmation(
  _company_id uuid,
  _package_id uuid,
  _duration_days integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  company_row public.companies%rowtype;
  package_row public.job_packages%rowtype;
  plan_row public.listing_plans%rowtype;
  selected_price integer;
  created_id uuid;
  request_reference_value text;
begin
  if actor_id is null
     or not exists (
       select 1 from public.profiles as profile_row
       where profile_row.id = actor_id
         and profile_row.status = 'active'
     ) then
    raise exception 'An active authenticated company member is required.'
      using errcode = '42501';
  end if;

  if _duration_days not in (1, 7, 30) then
    raise exception 'The selected listing duration is invalid.'
      using errcode = '22023';
  end if;

  select company.*
  into company_row
  from public.companies as company
  where company.id = _company_id
  for update;

  if not found
     or company_row.verification_status <> 'verified'
     or not public.is_active_company_member(
       _company_id,
       array['owner', 'recruiter', 'billing']::public.company_role[]
     ) then
    raise exception 'A verified company with an authorized active member is required.'
      using errcode = '42501';
  end if;

  select package.*
  into package_row
  from public.job_packages as package
  where package.id = _package_id
    and package.is_active
  for share;

  if not found then
    raise exception 'The selected operational package is unavailable.'
      using errcode = '22023';
  end if;

  select plan.*
  into plan_row
  from public.listing_plans as plan
  where plan.code = package_row.code
    and plan.is_active
  for share;

  if not found
     or plan_row.listing_count is null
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

  -- Locking the company row above serializes repeat clicks from the same
  -- company. Reuse an existing open request for the same package/duration.
  select payment.id
  into created_id
  from public.payment_confirmations as payment
  where payment.company_id = _company_id
    and payment.package_id = _package_id
    and payment.duration_days = _duration_days
    and payment.status = 'pending'
  order by payment.requested_at desc
  limit 1
  for update;

  if created_id is not null then
    return created_id;
  end if;

  request_reference_value := 'IBK-' || pg_catalog.upper(
    pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12)
  );

  insert into public.payment_confirmations (
    company_id,
    package_id,
    amount,
    currency,
    request_reference,
    requested_by,
    duration_days,
    package_code_snapshot,
    package_name_snapshot,
    max_active_jobs_snapshot,
    status
  )
  values (
    _company_id,
    _package_id,
    selected_price,
    'TRY',
    request_reference_value,
    actor_id,
    _duration_days,
    package_row.code,
    package_row.display_name,
    package_row.max_active_jobs,
    'pending'
  )
  returning id into created_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    actor_id,
    'payment_confirmation.requested',
    'payment_confirmation',
    created_id,
    pg_catalog.jsonb_build_object(
      'company_id', _company_id,
      'package_code', package_row.code,
      'duration_days', _duration_days,
      'amount', selected_price,
      'currency', 'TRY'
    )
  );

  return created_id;
end;
$function$;

drop function public.admin_confirm_payment(uuid);

create function public.admin_confirm_payment(
  _confirmation_id uuid,
  _bank_reference_normalized text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  confirmation_row public.payment_confirmations%rowtype;
  company_row public.companies%rowtype;
  package_row public.job_packages%rowtype;
  normalized_bank_reference text := pg_catalog.upper(
    pg_catalog.regexp_replace(
      pg_catalog.btrim(coalesce(_bank_reference_normalized, '')),
      '[[:space:]]', '', 'g'
    )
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

  select payment.*
  into confirmation_row
  from public.payment_confirmations as payment
  where payment.id = _confirmation_id
  for update;

  if not found or confirmation_row.status <> 'pending' then
    raise exception 'Only a pending payment request can be confirmed.'
      using errcode = '22023';
  end if;

  select company.*
  into company_row
  from public.companies as company
  where company.id = confirmation_row.company_id
  for update;

  if not found or company_row.verification_status <> 'verified' then
    raise exception 'A verified company is required to activate the package.'
      using errcode = '42501';
  end if;

  select package.*
  into package_row
  from public.job_packages as package
  where package.id = confirmation_row.package_id
    and package.is_active
  for share;

  if not found then
    raise exception 'The operational package has been deactivated; review the request before accepting payment.'
      using errcode = '22023';
  end if;

  if package_row.code <> confirmation_row.package_code_snapshot then
    raise exception 'The package code changed after this request was created.'
      using errcode = '22023';
  end if;

  update public.company_job_package_assignments
  set revoked_at = now_at
  where company_id = confirmation_row.company_id
    and revoked_at is null;

  insert into public.company_job_package_assignments (
    company_id,
    package_id,
    max_active_jobs_snapshot,
    job_duration_days_snapshot,
    assigned_by,
    starts_at,
    expires_at
  )
  values (
    confirmation_row.company_id,
    confirmation_row.package_id,
    confirmation_row.max_active_jobs_snapshot,
    confirmation_row.duration_days,
    actor_id,
    now_at,
    null
  )
  returning id into assignment_id;

  update public.payment_confirmations
  set
    status = 'confirmed',
    reviewed_by = actor_id,
    reviewed_at = now_at,
    bank_reference_normalized = normalized_bank_reference
  where id = _confirmation_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    actor_id,
    'payment_confirmation.confirmed',
    'payment_confirmation',
    _confirmation_id,
    pg_catalog.jsonb_build_object(
      'company_id', confirmation_row.company_id,
      'package_code', confirmation_row.package_code_snapshot,
      'package_name', confirmation_row.package_name_snapshot,
      'max_active_jobs', confirmation_row.max_active_jobs_snapshot,
      'duration_days', confirmation_row.duration_days,
      'amount', confirmation_row.amount,
      'currency', confirmation_row.currency,
      'bank_reference_hash', pg_catalog.md5(normalized_bank_reference),
      'assignment_id', assignment_id
    )
  );
end;
$function$;

create function public.admin_reject_payment_confirmation(
  _confirmation_id uuid,
  _review_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  confirmation_row public.payment_confirmations%rowtype;
  normalized_note text := pg_catalog.btrim(coalesce(_review_note, ''));
begin
  if actor_id is null or not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if pg_catalog.char_length(normalized_note) not between 1 and 2000 then
    raise exception 'A reason is required when rejecting a payment request.'
      using errcode = '22023';
  end if;

  select payment.*
  into confirmation_row
  from public.payment_confirmations as payment
  where payment.id = _confirmation_id
  for update;

  if not found or confirmation_row.status <> 'pending' then
    raise exception 'Only a pending payment request can be rejected.'
      using errcode = '22023';
  end if;

  update public.payment_confirmations
  set
    status = 'rejected',
    reviewed_by = actor_id,
    reviewed_at = pg_catalog.now(),
    review_note = normalized_note
  where id = _confirmation_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  )
  values (
    actor_id,
    'payment_confirmation.rejected',
    'payment_confirmation',
    _confirmation_id,
    pg_catalog.jsonb_build_object(
      'company_id', confirmation_row.company_id,
      'package_code', confirmation_row.package_code_snapshot,
      'reason', normalized_note
    )
  );
end;
$function$;

revoke all on function public.create_payment_confirmation(uuid, uuid, integer)
  from public, anon, authenticated;
revoke all on function public.admin_confirm_payment(uuid, text)
  from public, anon, authenticated;
revoke all on function public.admin_reject_payment_confirmation(uuid, text)
  from public, anon, authenticated;

grant execute on function public.create_payment_confirmation(uuid, uuid, integer)
  to authenticated;
grant execute on function public.admin_confirm_payment(uuid, text)
  to authenticated;
grant execute on function public.admin_reject_payment_confirmation(uuid, text)
  to authenticated;

commit;
