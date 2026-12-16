begin;

select plan(18);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('f1000000-0000-4000-8000-000000000001', 'manual-owner-a@example.test', '{"display_name":"Manual Owner A"}'),
  ('f1000000-0000-4000-8000-000000000002', 'manual-owner-b@example.test', '{"display_name":"Manual Owner B"}'),
  ('f1000000-0000-4000-8000-000000000003', 'manual-admin@example.test', '{"display_name":"Manual Admin"}');

insert into public.user_roles (user_id, role)
values ('f1000000-0000-4000-8000-000000000003', 'platform_admin');

insert into public.payment_instruction_versions (
  id, beneficiary_name, bank_name, iban_restricted_value, currency, instructions, active_from, created_by
)
values (
  'f4000000-0000-4000-8000-000000000001',
  'Synthetic Test Beneficiary',
  'Synthetic Test Bank',
  'GB82WEST12345698765432',
  'TRY',
  'Database-test-only payment instructions.',
  pg_catalog.now(),
  'f1000000-0000-4000-8000-000000000003'
);

insert into public.companies (id, name, slug, verification_status)
values
  ('f2000000-0000-4000-8000-000000000001', 'Manual Company A', 'manual-company-a', 'verified'),
  ('f2000000-0000-4000-8000-000000000002', 'Manual Company B', 'manual-company-b', 'verified');

insert into public.company_members (company_id, user_id, membership_role, status)
values
  ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'owner', 'active'),
  ('f2000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', 'owner', 'active');

insert into public.job_packages (
  id, code, display_name, description, max_active_jobs,
  job_duration_days, is_active
)
values (
  'f3000000-0000-4000-8000-000000000001',
  'manual-flow-test',
  'Manual Flow Test',
  'Synthetic package for the manual IBAN request flow test.',
  3,
  30,
  true
);

insert into public.listing_plans (
  code, audience, name, blurb, features, color, listing_count,
  price_1, price_7, price_30, is_active, sort_order
)
values (
  'manual-flow-test',
  'TEST EMPLOYERS',
  'Manual Flow Test',
  'Synthetic public price row.',
  array['Three concurrent job listings'],
  '#336699',
  3,
  101,
  707,
  3030,
  true,
  0
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $$select public.create_payment_confirmation(
      'f2000000-0000-4000-8000-000000000002',
      'f3000000-0000-4000-8000-000000000001',
      7
    )$$,
  '42501',
  null,
  'a company owner cannot create a payment request for another company'
);

select set_config(
  'test.manual_request_a',
  public.create_payment_confirmation(
    'f2000000-0000-4000-8000-000000000001',
    'f3000000-0000-4000-8000-000000000001',
    7
  )::text,
  true
);

select is(
  (select amount
   from public.payment_confirmations
   where id = current_setting('test.manual_request_a')::uuid),
  707,
  'the request amount is derived from the server-managed seven-day price'
);

select is(
  (select duration_days
   from public.payment_confirmations
   where id = current_setting('test.manual_request_a')::uuid),
  7,
  'the selected listing duration is retained on the payment request'
);

select is(
  (select max_active_jobs_snapshot
   from public.payment_confirmations
   where id = current_setting('test.manual_request_a')::uuid),
  3,
  'the active listing capacity is snapshotted from the package'
);

select ok(
  (select request_reference ~ '^IBK-[A-F0-9]{12}
  public.create_payment_confirmation(
    'f2000000-0000-4000-8000-000000000001',
    'f3000000-0000-4000-8000-000000000001',
    7
  )::text,
  current_setting('test.manual_request_a'),
  'repeated submission reuses the same open request after transfer details have been submitted'
);

select is(
  (select count(*)::integer
   from public.payment_confirmations
   where company_id = 'f2000000-0000-4000-8000-000000000001'
     and status in ('pending', 'payment_submitted')),
  1,
  'rapid repeat requests do not create duplicate open payment requests'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer
   from public.payment_confirmations
   where company_id = 'f2000000-0000-4000-8000-000000000001'),
  0,
  'another company cannot read the first company payment request'
);

select throws_ok(
  $$update public.payment_confirmations
    set amount = 1
    where id = current_setting('test.manual_request_a')::uuid$$,
  '42501',
  null,
  'company members cannot directly change payment request amounts'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_a')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  '42501',
  null,
  'an AAL1 administrator cannot activate paid listing rights'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_a')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  'an AAL2 administrator can confirm a bank-verified transfer'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select job_duration_days
   from public.get_company_job_entitlements(
     'f2000000-0000-4000-8000-000000000001'
   )),
  7,
  'the confirmed request activates the exact purchased seven-day listing duration'
);

select is(
  (select max_active_jobs
   from public.get_company_job_entitlements(
     'f2000000-0000-4000-8000-000000000001'
   )),
  3,
  'the confirmed request activates the purchased concurrent listing capacity'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select set_config(
  'test.manual_request_b',
  public.create_payment_confirmation(
    'f2000000-0000-4000-8000-000000000002',
    'f3000000-0000-4000-8000-000000000001',
    1
  )::text,
  true
);

select lives_ok(
  $select public.submit_package_payment(
      current_setting('test.manual_request_b')::uuid,
      'Manual Owner B',
      'TRANSFER-RECEIPT-B',
      pg_catalog.now()
    )$,
  'the second company also submits its transfer before duplicate-reference testing'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_b')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  '23505',
  null,
  'the same bank statement reference cannot confirm a second payment'
);

select lives_ok(
  $$select public.admin_reject_payment_confirmation(
      current_setting('test.manual_request_b')::uuid,
      'No matching incoming bank transfer was found.'
    )$$,
  'an AAL2 administrator can reject a request with an audit reason'
);

select is(
  (select status
   from public.payment_confirmations
   where id = current_setting('test.manual_request_b')::uuid),
  'rejected',
  'a rejected payment request remains in the history instead of being deleted'
);

select * from finish();
rollback;

   from public.payment_confirmations
   where id = current_setting('test.manual_request_a')::uuid),
  'the request receives a human-readable unique reference'
);

select lives_ok(
  $select public.submit_package_payment(
      current_setting('test.manual_request_a')::uuid,
      'Manual Owner A',
      'TRANSFER-RECEIPT-A',
      pg_catalog.now()
    )$,
  'the company member submits transfer sender, reference and date before review'
);

select is(
  public.create_payment_confirmation(
    'f2000000-0000-4000-8000-000000000001',
    'f3000000-0000-4000-8000-000000000001',
    7
  )::text,
  current_setting('test.manual_request_a'),
  'repeated submission reuses the same open request after transfer details have been submitted'
);

select is(
  (select count(*)::integer
   from public.payment_confirmations
   where company_id = 'f2000000-0000-4000-8000-000000000001'
     and status in ('pending', 'payment_submitted')),
  1,
  'rapid repeat requests do not create duplicate open payment requests'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer
   from public.payment_confirmations
   where company_id = 'f2000000-0000-4000-8000-000000000001'),
  0,
  'another company cannot read the first company payment request'
);

select throws_ok(
  $$update public.payment_confirmations
    set amount = 1
    where id = current_setting('test.manual_request_a')::uuid$$,
  '42501',
  null,
  'company members cannot directly change payment request amounts'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_a')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  '42501',
  null,
  'an AAL1 administrator cannot activate paid listing rights'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_a')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  'an AAL2 administrator can confirm a bank-verified transfer'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select job_duration_days
   from public.get_company_job_entitlements(
     'f2000000-0000-4000-8000-000000000001'
   )),
  7,
  'the confirmed request activates the exact purchased seven-day listing duration'
);

select is(
  (select max_active_jobs
   from public.get_company_job_entitlements(
     'f2000000-0000-4000-8000-000000000001'
   )),
  3,
  'the confirmed request activates the purchased concurrent listing capacity'
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select set_config(
  'test.manual_request_b',
  public.create_payment_confirmation(
    'f2000000-0000-4000-8000-000000000002',
    'f3000000-0000-4000-8000-000000000001',
    1
  )::text,
  true
);

select public.submit_package_payment(
  current_setting('test.manual_request_b')::uuid,
  'Manual Owner B',
  'TRANSFER-RECEIPT-B',
  pg_catalog.now()
);

set local "request.jwt.claims" =
  '{"sub":"f1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.admin_confirm_payment(
      current_setting('test.manual_request_b')::uuid,
      'BANK-STATEMENT-0001'
    )$$,
  '23505',
  null,
  'the same bank statement reference cannot confirm a second payment'
);

select lives_ok(
  $$select public.admin_reject_payment_confirmation(
      current_setting('test.manual_request_b')::uuid,
      'No matching incoming bank transfer was found.'
    )$$,
  'an AAL2 administrator can reject a request with an audit reason'
);

select is(
  (select status
   from public.payment_confirmations
   where id = current_setting('test.manual_request_b')::uuid),
  'rejected',
  'a rejected payment request remains in the history instead of being deleted'
);

select * from finish();
rollback;
