begin;

select plan(8);

select ok(
  to_regclass('public.payment_confirmations') is not null,
  'the manual IBAN payment request table exists'
);

select ok(
  to_regclass('public.payment_confirmations_transfer_submitted_by_idx') is not null,
  'the transfer submitter foreign key has an index'
);

select ok(
  coalesce((
    select relrowsecurity
    from pg_class
    where oid = 'public.payment_instruction_versions'::regclass
  ), false),
  'bank instructions are protected by row-level security'
);

select ok(
  has_table_privilege('authenticated', 'public.payment_instruction_versions', 'SELECT')
  and not has_table_privilege('anon', 'public.payment_instruction_versions', 'SELECT'),
  'only authenticated sessions receive the bank-instruction read grant'
);

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'payment_instruction_versions'
      and policyname = 'payment_instruction_versions_company_read'
      and cmd = 'SELECT'
  ),
  'bank-instruction reads remain scoped by the reviewed member policy'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.submit_package_payment(uuid,text,text,timestamp with time zone)',
    'EXECUTE'
  ),
  'authenticated company members can submit their bank-transfer details through the guarded RPC'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.submit_package_payment(uuid,text,text,timestamp with time zone)',
    'EXECUTE'
  ),
  'anonymous visitors cannot submit bank-transfer details'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.create_payment_confirmation(uuid,uuid,integer)',
    'EXECUTE'
  )
  and not has_function_privilege(
    'anon',
    'public.create_payment_confirmation(uuid,uuid,integer)',
    'EXECUTE'
  ),
  'only authenticated company members can create package payment requests'
);

select * from finish();
rollback;
