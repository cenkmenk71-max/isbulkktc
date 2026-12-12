begin;

select plan(12);

select has_table('public', 'employer_prospects',
  'the private employer prospect table exists');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.employer_prospects'::regclass),
  'row-level security is enabled on employer prospects'
);

select ok(
  not has_table_privilege('anon', 'public.employer_prospects', 'SELECT'),
  'anonymous visitors cannot read employer prospects directly'
);

select ok(
  not has_table_privilege('authenticated', 'public.employer_prospects', 'SELECT'),
  'signed-in users cannot read employer prospects directly'
);

select ok(
  has_table_privilege('service_role', 'public.employer_prospects', 'SELECT'),
  'service role retains controlled operational access'
);

select ok(
  has_function_privilege('authenticated', 'public.admin_list_employer_prospects()', 'EXECUTE'),
  'authenticated role can invoke the MFA-guarded admin list RPC'
);

select ok(
  not has_function_privilege('anon', 'public.admin_list_employer_prospects()', 'EXECUTE'),
  'anonymous role cannot invoke the admin list RPC'
);

select ok(
  has_function_privilege('authenticated', 'public.admin_update_employer_prospect(uuid, text, text)', 'EXECUTE'),
  'authenticated role can invoke the MFA-guarded admin update RPC'
);

select ok(
  not has_function_privilege('anon', 'public.admin_update_employer_prospect(uuid, text, text)', 'EXECUTE'),
  'anonymous role cannot invoke the admin update RPC'
);

select is(
  (select count(*)::integer from public.employer_prospects),
  7,
  'the source PDF imports seven distinct employer/source records'
);

select is(
  (select source_contact_phone from public.employer_prospects where source_key = 'narin-eatery-lefkosa'),
  '0548 895 30 33',
  'Narin Eatery phone is preserved exactly as printed in the PDF'
);

select is(
  (select source_contact_email from public.employer_prospects where source_key = 'kti-koop-secretary'),
  'info@kti-koop.com',
  'KTI-KOOP email is preserved exactly as printed in the PDF'
);

select * from finish();
rollback;
