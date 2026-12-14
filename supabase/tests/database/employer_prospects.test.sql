begin;
select plan(18);
select ok(not has_table_privilege('anon','public.employer_prospects','SELECT'),'anon cannot read prospects');
select ok(not has_table_privilege('authenticated','public.employer_prospects','SELECT'),'authenticated cannot read prospects directly');
select ok(not has_table_privilege('authenticated','public.employer_prospects','UPDATE'),'authenticated cannot update prospects directly');
select ok(not has_table_privilege('anon','public.employer_prospect_events','SELECT'),'anon cannot read prospect events');
select ok(not has_table_privilege('authenticated','public.employer_prospect_events','SELECT'),'authenticated cannot read prospect events directly');
select ok(has_function_privilege('authenticated','public.admin_list_employer_prospects()','EXECUTE'),'authenticated can invoke guarded list RPC');
select ok(not has_function_privilege('anon','public.admin_list_employer_prospects()','EXECUTE'),'anon cannot invoke list RPC');
select ok(not has_function_privilege('anon','public.admin_update_employer_prospect(text,text,text)','EXECUTE'),'anon cannot invoke update RPC');

-- Synthetic-only fixtures. Never copy source-document contacts into committed SQL.
insert into public.employer_prospects
  (source_key, organization_name, record_kind, location, role_title, role_details,
   phone, email, source_document, source_pages, source_excerpt)
values
  ('narin-eatery-lefkosa', 'Example Employer One', 'direct_employer', 'Sample District',
   'Cashier', 'Synthetic test role details.', '+1-202-555-0101', null,
   'synthetic-test-fixture', array[1,2], 'Synthetic fixture only; no source contact.'),
  ('luna-chicken-komi', 'Example Employer Two', 'direct_employer', null,
   'Kitchen Assistant', 'Synthetic test role details.', '+1-202-555-0102', null,
   'synthetic-test-fixture', array[3], 'Synthetic fixture only; no source contact.'),
  ('mado-lefkosa-dereboyu', 'Example Employer Three', 'direct_employer', 'Sample District',
   'Delivery Assistant', 'Synthetic test role details.', null, null,
   'synthetic-test-fixture', array[4], 'Synthetic fixture only; no source contact.'),
  ('pidecy-girne', 'Example Employer Four', 'direct_employer', 'Sample District',
   'Kitchen Team', 'Four synthetic roles.', '+1-202-555-0103', null,
   'synthetic-test-fixture', array[5], 'Synthetic fixture only; no source contact.'),
  ('taskin-homes-maintenance', 'Example Employer Five', 'direct_employer', null,
   'Maintenance Assistant', 'Synthetic test role details.', null, null,
   'synthetic-test-fixture', array[6], 'Synthetic fixture only; no source contact.'),
  ('kti-koop-secretary', 'Example Employer Six', 'direct_employer', null,
   'Office Assistant', 'Synthetic test role details.', null, 'hr@example.invalid',
   'synthetic-test-fixture', array[7], 'Synthetic fixture only; no source contact.'),
  ('munhal-kibris-sales-consultant', 'Example Recruitment Channel', 'recruitment_channel', 'Sample District',
   'Sales Assistant', 'Synthetic recruitment-channel fixture.', null, null,
   'synthetic-test-fixture', array[8], 'Synthetic fixture only; employer source is unspecified.');

select is((select count(*)::integer from public.employer_prospects),7,'seven synthetic test records inserted');
select is((select source_pages from public.employer_prospects where source_key='narin-eatery-lefkosa'),array[1,2],'synthetic fixture retains only declared source pages');
select is((select phone from public.employer_prospects where source_key='narin-eatery-lefkosa'), '+1-202-555-0101', 'Narin synthetic fixture uses a reserved fictional phone');
select is((select phone from public.employer_prospects where source_key='luna-chicken-komi'), '+1-202-555-0102', 'Luna synthetic fixture uses a reserved fictional phone');
select is((select phone from public.employer_prospects where source_key='pidecy-girne'), '+1-202-555-0103', 'PideCY synthetic fixture uses a reserved fictional phone');
select is((select email from public.employer_prospects where source_key='kti-koop-secretary'),'hr@example.invalid','KTI synthetic fixture uses reserved invalid-domain email');
select is((select record_kind from public.employer_prospects where source_key='munhal-kibris-sales-consultant'),'recruitment_channel','Münhal Kıbrıs is a recruitment channel, not the unnamed employer');
select ok((select phone is null from public.employer_prospects where source_key='mado-lefkosa-dereboyu'),'synthetic MADO fixture leaves source contact empty');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"84000000-0000-4000-8000-000000000099","role":"authenticated","aal":"aal1"}';
select throws_ok(
 $q$select public.admin_list_employer_prospects()$q$,
 '42501', null, 'an AAL1 session without an active admin profile cannot read the queue'
);
select throws_ok(
 $q$select public.admin_update_employer_prospect('narin-eatery-lefkosa','contacted',null)$q$,
 '42501', null, 'an AAL1 session cannot change a prospect status'
);
reset role;

select * from finish();
rollback;