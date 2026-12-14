begin;

select plan(18);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('b3100000-0000-4000-8000-000000000001', 'payment-console-aal1@example.test', '{"display_name":"Payment Console AAL1"}'),
  ('b3100000-0000-4000-8000-000000000002', 'payment-console-member@example.test', '{"display_name":"Payment Console Member"}'),
  ('b3100000-0000-4000-8000-000000000003', 'payment-console-admin@example.test', '{"display_name":"Payment Console Admin"}');

insert into public.user_roles (user_id, role)
values
  ('b3100000-0000-4000-8000-000000000001', 'platform_admin'),
  ('b3100000-0000-4000-8000-000000000003', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values (
  'b3200000-0000-4000-8000-000000000001',
  'Payment Console Test Co',
  'payment-console-test-co',
  'verified'
);

insert into public.payment_instruction_versions (
  id, beneficiary_name, bank_name, iban_restricted_value, currency,
  instructions, active_from, created_by
)
values (
  'b3300000-0000-4000-8000-000000000001',
  'Synthetic Beneficiary',
  'Synthetic Bank',
  'TR330006100519786457841326',
  'TRY',
  'Synthetic test payment instructions',
  now() - interval '1 day',
  'b3100000-0000-4000-8000-000000000003'
);

insert into public.orders (
  id, company_id, status, total_minor, currency, reference_code,
  package_snapshot, payment_instructions_version_id, expires_at
)
values (
  'b3400000-0000-4000-8000-000000000001',
  'b3200000-0000-4000-8000-000000000001',
  'payment_submitted',
  12345,
  'TRY',
  'IBAN-ADMIN-TEST-01',
  '{"plan_code":"payment-console-test","name":"Payment Console Plan","job_credits":4,"duration_days":30}'::jsonb,
  'b3300000-0000-4000-8000-000000000001',
  now() + interval '2 days'
);

insert into public.payment_submissions (
  id, order_id, submitted_by, sender_name, transfer_reference,
  amount_minor, currency, transferred_at, status
)
values (
  'b3500000-0000-4000-8000-000000000001',
  'b3400000-0000-4000-8000-000000000001',
  'b3100000-0000-4000-8000-000000000002',
  'Synthetic Sender',
  'BANK-REPORTED-001',
  12345,
  'TRY',
  now() - interval '1 hour',
  'submitted'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b3100000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select * from public.admin_list_payment_review_queue()$$,
  '42501',
  null,
  'an AAL1 administrator cannot list bank-transfer submissions'
);

select throws_ok(
  $$select * from public.admin_list_payment_instruction_versions()$$,
  '42501',
  null,
  'an AAL1 administrator cannot read bank-account instructions'
);

set local "request.jwt.claims" =
  '{"sub":"b3100000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select * from public.admin_list_payment_review_queue()$$,
  '42501',
  null,
  'an AAL2 non-admin cannot list bank-transfer submissions'
);

select throws_ok(
  $$select * from public.admin_list_payment_instruction_versions()$$,
  '42501',
  null,
  'an AAL2 non-admin cannot read bank-account instructions'
);

set local "request.jwt.claims" =
  '{"sub":"b3100000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select is(
  (select count(*)::integer from public.admin_list_payment_review_queue()),
  1,
  'an AAL2 platform administrator can view the pending IBAN transfer'
);

select is(
  (select transfer_reference from public.admin_list_payment_review_queue()),
  'BANK-REPORTED-001',
  'the payment review RPC returns the employer-reported transfer reference'
);

select is(
  (select iban_restricted_value from public.admin_list_payment_instruction_versions()
   where id = 'b3300000-0000-4000-8000-000000000001'),
  'TR330006100519786457841326',
  'the AAL2 administrator can read the stored payment instruction'
);

select throws_ok(
  $$select public.admin_save_payment_instructions(
      'Short', 'Bank', 'NOT-AN-IBAN', 'TRY', null, now(), null, null
    )$$,
  '22023',
  null,
  'invalid bank account data is rejected at the database boundary'
);

select throws_ok(
  $$select public.admin_save_payment_instructions(
      'Synthetic Beneficiary',
      'Synthetic Bank',
      'TR000000000000000000000000',
      'TRY',
      'Invalid test checksum',
      now() + interval '1 minute',
      null,
      null
    )$$,
  '22023',
  null,
  'a syntactically shaped IBAN with an invalid MOD-97 checksum is rejected'
);

select lives_ok(
  $$select public.admin_save_payment_instructions(
      'Synthetic Beneficiary 2',
      'Synthetic Bank 2',
      'tr33 0006 1005 1978 6457 8413 26',
      'TRY',
      'Updated synthetic test instructions',
      now() + interval '1 minute',
      null,
      null
    )$$,
  'an AAL2 administrator can create a validated next instruction version'
);

select is(
  (select count(*)::integer from public.admin_list_payment_instruction_versions()),
  2,
  'the payment instruction history preserves the previous version'
);

select lives_ok(
  $$select public.review_payment_submission(
      'b3400000-0000-4000-8000-000000000001',
      'b3500000-0000-4000-8000-000000000001'
    )$$,
  'an AAL2 administrator can move a transfer submission into review'
);

select is(
  (select submission_status::text from public.admin_list_payment_review_queue()),
  'under_review',
  'the review queue reflects the under-review submission state'
);

select throws_ok(
  $$select public.admin_reconcile_payment(
      'b3400000-0000-4000-8000-000000000001',
      'b3500000-0000-4000-8000-000000000001',
      'accepted',
      'BANK-STATEMENT-001',
      'Synthetic statement verified',
      null
    )$$,
  '55000',
  null,
  'even an AAL2 administrator cannot accept payment before entitlement fulfillment is wired'
);

select is(
  (select count(*)::integer from public.admin_list_payment_review_queue()),
  1,
  'a blocked acceptance leaves the transfer visible in the review queue'
);

select lives_ok(
  $$select public.admin_reconcile_payment(
      'b3400000-0000-4000-8000-000000000001',
      'b3500000-0000-4000-8000-000000000001',
      'rejected',
      'BANK-STATEMENT-001',
      'Synthetic rejection reason',
      null
    )$$,
  'an AAL2 administrator can reject a transfer with a documented reason'
);

select is(
  (select count(*)::integer from public.admin_list_payment_review_queue()),
  0,
  'a rejected transfer leaves the pending-review queue'
);

reset role;

select is(
  (select count(*)::integer from public.audit_logs
   where action = 'payment_instructions.updated'
     and resource_id is not null),
  1,
  'saving a payment instruction version writes an audit event'
);

select * from finish();
rollback;
