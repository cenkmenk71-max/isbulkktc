begin;

select plan(23);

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

insert into auth.users (id, email, raw_user_meta_data)
values
  ('65000000-0000-4000-8000-000000000001', 'prospect-aal1-admin@example.test', '{"display_name":"AAL1 Admin"}'),
  ('65000000-0000-4000-8000-000000000002', 'prospect-aal2-member@example.test', '{"display_name":"AAL2 Member"}');

insert into public.user_roles (user_id, role)
values ('65000000-0000-4000-8000-000000000001', 'platform_admin');

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"65000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $q$select * from public.admin_list_employer_prospects()$q$,
  '42501',
  null,
  'a platform administrator without aal2 cannot read employer prospects'
);

select throws_ok(
  $q$select public.admin_update_employer_prospect(
      '00000000-0000-4000-8000-000000000000', 'closed', null
    )$q$,
  '42501',
  null,
  'a platform administrator without aal2 cannot update employer prospects'
);

set local "request.jwt.claims" =
  '{"sub":"65000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $q$select * from public.admin_list_employer_prospects()$q$,
  '42501',
  null,
  'a platform administrator without an assurance claim cannot read employer prospects'
);

select throws_ok(
  $q$select public.admin_update_employer_prospect(
      '00000000-0000-4000-8000-000000000000', 'closed', null
    )$q$,
  '42501',
  null,
  'a platform administrator without an assurance claim cannot update employer prospects'
);

set local "request.jwt.claims" =
  '{"sub":"65000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $q$select * from public.admin_list_employer_prospects()$q$,
  '42501',
  null,
  'aal2 without the platform administrator role cannot read employer prospects'
);

select throws_ok(
  $q$select public.admin_update_employer_prospect(
      '00000000-0000-4000-8000-000000000000', 'closed', null
    )$q$,
  '42501',
  null,
  'aal2 without the platform administrator role cannot update employer prospects'
);

reset role;

-- Synthetic-only fixture data. No source-document or real prospect contacts.
insert into public.employer_prospects
  (source_key, employer_name, publisher_name, role_titles, location,
   source_contact_phone, source_contact_email, source_pages, source_excerpt, source_reference)
values
  ('narin-eatery-lefkosa', 'Example Employer One', 'Synthetic Test Publisher', array['Cashier'],
   'Sample District', '+1-202-555-0101', null, array[1,2]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('luna-chicken-komi', 'Example Employer Two', 'Synthetic Test Publisher', array['Kitchen Assistant'],
   null, '+1-202-555-0102', null, array[3]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('mado-lefkosa-dereboyu', 'Example Employer Three', 'Synthetic Test Publisher', array['Delivery Assistant'],
   'Sample District', null, null, array[4]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('pidecy-girne', 'Example Employer Four', 'Synthetic Test Publisher',
   array['Role One','Role Two','Role Three','Role Four'], 'Sample District',
   '+1-202-555-0103', null, array[5]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('taskin-homes-maintenance', 'Example Employer Five', 'Synthetic Test Publisher', array['Maintenance Assistant'],
   null, null, null, array[6]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('kti-koop-secretary', 'Example Employer Six', 'Synthetic Test Publisher', array['Office Assistant'],
   null, null, 'hr@example.invalid', array[7]::smallint[],
   'Synthetic test fixture; no source contact.', 'synthetic-test-fixture'),
  ('munhal-kibris-clothing-retail-confidential', null, 'Synthetic Recruitment Channel',
   array['Sales Assistant'], 'Sample District', null, null, array[8]::smallint[],
   'Synthetic recruitment-channel fixture; employer intentionally unspecified.', 'synthetic-test-fixture');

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

select is(
  (select source_contact_phone from public.employer_prospects where source_key = 'mado-lefkosa-dereboyu'),
  null,
  'MADO has no invented contact number because the PDF does not show one'
);

select is(
  (select source_contact_phone from public.employer_prospects where source_key = 'taskin-homes-maintenance'),
  null,
  'synthetic maintenance fixture leaves source contact empty'
);

select is(
  (select employer_name from public.employer_prospects where source_key = 'munhal-kibris-clothing-retail-confidential'),
  null,
  'the synthetic recruitment channel keeps employer name unspecified'
);

select is(
  (select source_pages from public.employer_prospects where source_key = 'narin-eatery-lefkosa'),
  array[1,2]::smallint[],
  'synthetic fixture keeps its declared source page array'
);

select is(
  (select cardinality(role_titles)::integer from public.employer_prospects where source_key = 'pidecy-girne'),
  4,
  'all four PideCY roles from the PDF are preserved'
);

select * from finish();
rollback;
