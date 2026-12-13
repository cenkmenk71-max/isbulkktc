begin;

select plan(42);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('b1000000-0000-4000-8000-000000000001', 'billing-owner-a@example.test', '{"display_name":"Billing Owner A"}'),
  ('b1000000-0000-4000-8000-000000000002', 'billing-owner-b@example.test', '{"display_name":"Billing Owner B"}'),
  ('b1000000-0000-4000-8000-000000000003', 'billing-platform-admin@example.test', '{"display_name":"Billing Platform Admin"}');

insert into public.user_roles (user_id, role)
values ('b1000000-0000-4000-8000-000000000003', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values
  ('b2000000-0000-4000-8000-000000000001', 'Billing Company A', 'billing-company-a', 'verified'),
  ('b2000000-0000-4000-8000-000000000002', 'Billing Company B', 'billing-company-b', 'verified');

insert into public.company_members (company_id, user_id, membership_role, status)
values
  ('b2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'owner', 'active'),
  ('b2000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'owner', 'active');

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, reviewed_by, reviewed_at
)
values
  ('b3000000-0000-4000-8000-000000000001',
   'b2000000-0000-4000-8000-000000000001',
   'b1000000-0000-4000-8000-000000000001',
   'Billing Credit Job One', 'billing-credit-job-one',
   'An approved job for testing paid credit consumption.',
   'A sufficiently long description for the first paid-credit publication regression test.',
   'full_time', 'on_site', 'approved',
   'b1000000-0000-4000-8000-000000000003', now()),
  ('b3000000-0000-4000-8000-000000000002',
   'b2000000-0000-4000-8000-000000000001',
   'b1000000-0000-4000-8000-000000000001',
   'Billing Credit Job Two', 'billing-credit-job-two',
   'A second approved job for testing paid credit consumption.',
   'A sufficiently long description for the second paid-credit publication regression test.',
   'full_time', 'on_site', 'approved',
   'b1000000-0000-4000-8000-000000000003', now()),
  ('b3000000-0000-4000-8000-000000000003',
   'b2000000-0000-4000-8000-000000000001',
   'b1000000-0000-4000-8000-000000000001',
   'Billing Credit Job Three', 'billing-credit-job-three',
   'A third approved job for testing paid credit consumption.',
   'A sufficiently long description for the third paid-credit publication regression test.',
   'full_time', 'on_site', 'approved',
   'b1000000-0000-4000-8000-000000000003', now()),
  ('b3000000-0000-4000-8000-000000000004',
   'b2000000-0000-4000-8000-000000000001',
   'b1000000-0000-4000-8000-000000000001',
   'Billing Credit Job Four', 'billing-credit-job-four',
   'A fourth approved job for testing insufficient paid credits.',
   'A sufficiently long description for the fourth paid-credit publication regression test.',
   'full_time', 'on_site', 'approved',
   'b1000000-0000-4000-8000-000000000003', now());

insert into public.listing_plans (
  code, audience, name, listing_count, price_1, price_7, price_30,
  color, is_active, sort_order
)
values (
  'billing-test', 'employer', 'Billing test plan', 3, 100, 200, 300,
  '#336699', true, 0
);

insert into public.payment_instruction_versions (
  beneficiary_name, bank_name, iban_restricted_value, currency,
  active_from, created_by
)
values (
  'Synthetic Beneficiary', 'Synthetic Bank', 'TR330006100519786457841326',
  'TRY', now() - interval '1 day', 'b1000000-0000-4000-8000-000000000003'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select ok(
  public.is_valid_iban('TR330006100519786457841326'),
  'a checksum-valid Turkish IBAN passes validation'
);

select ok(
  not public.is_valid_iban('TR000000000000000000000000'),
  'an IBAN with an invalid checksum is rejected'
);

select ok(
  public.is_bank_transfer_checkout_available(),
  'checkout is available when active TRY instructions contain a checksum-valid IBAN'
);

reset role;
update public.payment_instruction_versions
set iban_restricted_value = 'TR000000000000000000000000'
where created_by = 'b1000000-0000-4000-8000-000000000003';
set local role authenticated;

select ok(
  not public.is_bank_transfer_checkout_available(),
  'checkout is blocked when the configured IBAN checksum is invalid'
);

reset role;
update public.payment_instruction_versions
set iban_restricted_value = 'TR330006100519786457841326',
    currency = 'USD'
where created_by = 'b1000000-0000-4000-8000-000000000003';
set local role authenticated;

select ok(
  not public.is_bank_transfer_checkout_available(),
  'checkout is blocked when active payment instructions use a non-TRY currency'
);

reset role;
update public.payment_instruction_versions
set currency = 'TRY'
where created_by = 'b1000000-0000-4000-8000-000000000003';
set local role authenticated;

select ok(
  public.is_bank_transfer_checkout_available(),
  'checkout becomes available again after both IBAN and currency are corrected'
);

select throws_ok(
  $select public.create_order(
      'b2000000-0000-4000-8000-000000000001',
      'billing-test',
      null
    )$,
  '42501',
  null,
  'a null listing duration cannot default to the 30-day price'
);

select set_config(
  'test.billing_order_id',
  public.create_order(
    'b2000000-0000-4000-8000-000000000001',
    'billing-test',
    1
  )::text,
  true
);

select is(
  public.create_order(
    'b2000000-0000-4000-8000-000000000001',
    'billing-test',
    1
  )::text,
  current_setting('test.billing_order_id'),
  'a retry for the same active package and duration returns the existing order'
);

select is(
  (select count(*)::integer from public.orders),
  1,
  'an order retry does not create duplicate payment obligations'
);

select is(
  (select total_minor from public.orders
   where id = current_setting('test.billing_order_id')::uuid),
  100,
  'the order price is selected from the server-managed listing plan'
);

select is(
  (select package_snapshot ->> 'job_credits' from public.orders
   where id = current_setting('test.billing_order_id')::uuid),
  '3',
  'the order snapshots the plan credit quantity'
);

select is(
  (select count(*)::integer from public.orders),
  1,
  'a company member can read their own order'
);

select is(
  (
    select iban_restricted_value || '|' || reference_code
    from public.get_order_payment_instructions(
      current_setting('test.billing_order_id')::uuid
    )
  ),
  'TR000000000000000000000000|' ||
    (select reference_code from public.orders
     where id = current_setting('test.billing_order_id')::uuid),
  'payment instructions are returned only for the authorized order snapshot'
);

select throws_ok(
  $select public.submit_payment(
      current_setting('test.billing_order_id')::uuid,
      'Synthetic Sender',
      'transfer-underpaid',
      99,
      'TRY',
      now() - interval '1 hour',
      null
    )$,
  '42501',
  null,
  'a payment submission cannot declare an amount below the server-calculated order total'
);

select lives_ok(
  $select set_config(
      'test.billing_submission_id',
      public.submit_payment(
        current_setting('test.billing_order_id')::uuid,
        'Synthetic Sender',
        'transfer-test-001',
        100,
        'TRY',
        now() - interval '1 hour',
        null
      )::text,
      true
    )$$,
  'an authorized company member can submit a transfer for their own order'
);

select throws_ok(
  $$insert into public.payment_submissions (
      order_id, submitted_by, sender_name, transfer_reference, amount_minor,
      currency, transferred_at
    )
    values (
      current_setting('test.billing_order_id')::uuid,
      (select auth.uid()),
      'Synthetic Sender',
      'direct-write',
      100,
      'TRY',
      now()
    )$$,
  '42501',
  null,
  'payment submissions must go through the validated RPC'
);

set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer from public.orders),
  0,
  'a different company cannot read the order'
);

select throws_ok(
  $$select * from public.get_order_payment_instructions(
      current_setting('test.billing_order_id')::uuid
    )$$,
  '42501',
  null,
  'a different company cannot retrieve payment instructions'
);

select throws_ok(
  $$select public.review_payment_submission(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid
    )$$,
  '42501',
  null,
  'a non-admin company member cannot begin payment review'
);

set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $select public.review_payment_submission(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid
    )$,
  '42501',
  null,
  'an AAL1 platform administrator cannot begin payment review'
);

select throws_ok(
  $select public.admin_reconcile_payment(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid,
      'accepted',
      'BANK-REFERENCE-AAL1',
      null
    )$,
  '42501',
  null,
  'an AAL1 platform administrator cannot reconcile a payment'
);

select throws_ok(
  $select public.admin_save_payment_instructions(
      'Synthetic Beneficiary',
      'Synthetic Bank',
      'TR330006100519786457841326'
    )$,
  '42501',
  null,
  'an AAL1 platform administrator cannot change IBAN instructions'
);

select throws_ok(
  $select public.adjust_credit_balance(
      'b2000000-0000-4000-8000-000000000001',
      1,
      'manual_adjustment',
      'aal1-adjustment-test',
      'AAL1 must not adjust credits'
    )$,
  '42501',
  null,
  'an AAL1 platform administrator cannot change company credits'
);

set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $select public.admin_save_payment_instructions(
      'Synthetic Beneficiary Updated',
      'Synthetic Bank Updated',
      'TR330006100519786457841326',
      'TRY',
      'Synthetic test payment instructions'
    )$,
  'an MFA-verified platform administrator can append a valid TRY instruction version'
);

select lives_ok(
  $select public.review_payment_submission(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid
    )$$,
  'an MFA-verified platform administrator can begin payment review'
);

select lives_ok(
  $$select public.admin_reconcile_payment(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid,
      'accepted',
      'BANK-REFERENCE-001',
      null
    )$$,
  'a verified payment reconciliation records the order and credit grant atomically'
);

set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select status::text from public.orders
   where id = current_setting('test.billing_order_id')::uuid),
  'paid',
  'a reconciled payment moves the order to paid'
);

select is(
  (select available_balance from public.credit_accounts
   where company_id = 'b2000000-0000-4000-8000-000000000001'),
  3,
  'the paid order grants its snapshotted credits exactly once'
);

select is(
  (select entry_type::text || ':' || quantity_delta::text
   from public.credit_ledger_entries
   where order_id = current_setting('test.billing_order_id')::uuid),
  'purchase_grant:3',
  'the credit grant is recorded in the ledger'
);

select lives_ok(
  $select public.publish_approved_job(
      'b3000000-0000-4000-8000-000000000001'
    )$,
  'a paid order credit can publish an approved job without a legacy package assignment'
);

select is(
  (select status::text from public.jobs
   where id = 'b3000000-0000-4000-8000-000000000001'),
  'published',
  'credit-based publication moves the approved job to published'
);

select is(
  (select pg_catalog.floor(
      extract(epoch from expires_at - published_at) / 86400
    )::integer
   from public.jobs
   where id = 'b3000000-0000-4000-8000-000000000001'),
  1,
  'credit-based publication uses the duration snapshotted on the paid order'
);

select is(
  (select available_balance from public.credit_accounts
   where company_id = 'b2000000-0000-4000-8000-000000000001'),
  2,
  'publishing a job atomically consumes one available credit'
);

select is(
  (select entry_type::text || ':' || quantity_delta::text
   from public.credit_ledger_entries
   where order_id = current_setting('test.billing_order_id')::uuid
     and job_id = 'b3000000-0000-4000-8000-000000000001'),
  'job_consume:-1',
  'credit consumption is recorded as an immutable order-linked ledger entry'
);

select lives_ok(
  $select public.publish_approved_job(
      'b3000000-0000-4000-8000-000000000002'
    )$,
  'a second approved job consumes a second credit from the same paid order'
);

select is(
  (select available_balance from public.credit_accounts
   where company_id = 'b2000000-0000-4000-8000-000000000001'),
  1,
  'the credit account balance tracks the second publication'
);

select lives_ok(
  $select public.publish_approved_job(
      'b3000000-0000-4000-8000-000000000003'
    )$,
  'the final snapshotted credit can be consumed'
);

select is(
  (select available_balance from public.credit_accounts
   where company_id = 'b2000000-0000-4000-8000-000000000001'),
  0,
  'all three paid-order credits are consumed exactly once'
);

select throws_ok(
  $select public.publish_approved_job(
      'b3000000-0000-4000-8000-000000000004'
    )$,
  'P0001',
  null,
  'a company with no remaining paid credits cannot publish another job'
);

set local "request.jwt.claims" =
  '{"sub":"b1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.admin_reconcile_payment(
      current_setting('test.billing_order_id')::uuid,
      current_setting('test.billing_submission_id')::uuid,
      'accepted',
      'BANK-REFERENCE-001',
      null
    )$$,
  '22023',
  null,
  'a paid order cannot be reconciled or credited a second time'
);

select throws_ok(
  $$update public.credit_ledger_entries
    set quantity_delta = 99
    where order_id = current_setting('test.billing_order_id')::uuid$$,
  '42501',
  null,
  'client roles cannot mutate credit ledger entries'
);

select throws_ok(
  $$select count(*) from public.payment_reconciliations$$,
  '42501',
  null,
  'payment reconciliation records are not directly readable by clients'
);

select * from finish();
rollback;
