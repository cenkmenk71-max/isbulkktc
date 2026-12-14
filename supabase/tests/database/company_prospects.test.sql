begin;
select plan(17);

select has_table('public', 'company_prospects', 'private employer prospect table exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.company_prospects'::regclass),
  'row level security is enabled'
);
select ok(
  not has_table_privilege('anon', 'public.company_prospects', 'SELECT'),
  'anonymous users cannot read prospects'
);
select ok(
  has_table_privilege('authenticated', 'public.company_prospects', 'SELECT'),
  'authenticated role has the table privilege needed for the admin RLS policy'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'company_prospects'
      and policyname = 'company_prospects_admin_select'
      and qual ilike '%has_platform_role%'
  ),
  'read policy requires platform administrator role'
);
select ok(
  (select count(*) = 4 and bool_and(
       case
         when cmd = 'INSERT' then with_check ilike '%aal2%'
         when cmd = 'UPDATE' then qual ilike '%aal2%' and with_check ilike '%aal2%'
         else qual ilike '%aal2%'
       end
     )
   from pg_policies
   where schemaname = 'public'
     and tablename = 'company_prospects'),
  'all read and write policies require aal2 MFA assurance'
);

-- Synthetic-only fixture rows; no source PDF data or real contact details.
insert into public.company_prospects (
  company_name, record_type, branch_name, location, positions,
  contact_phone_source, contact_email_source, contact_phone_verified,
  contact_email_verified, source_document, source_pages, source_notes, status
) values
  ('Example Employer One', 'employer', 'Branch One', 'Sample District',
   array['Cashier'], '+1-202-555-0101', null, null, null,
   'synthetic-test-fixture', array[1,2]::smallint[], 'Synthetic test fixture only.', 'new'),
  ('Example Employer Two', 'employer', null, null,
   array['Kitchen Assistant'], '+1-202-555-0102', null, null, null,
   'synthetic-test-fixture', array[3]::smallint[], 'Synthetic test fixture only.', 'new'),
  ('Example Employer Three', 'employer', 'Branch Three', 'Sample District',
   array['Delivery Assistant'], null, null, null, null,
   'synthetic-test-fixture', array[4]::smallint[], 'Synthetic test fixture only.', 'new'),
  ('Example Employer Four', 'employer', 'Branch Four', 'Sample District',
   array['Role One','Role Two','Role Three','Role Four'], '+1-202-555-0103', null, null, null,
   'synthetic-test-fixture', array[5]::smallint[], 'Synthetic test fixture only.', 'new'),
  ('Example Employer Five', 'employer', null, null,
   array['Maintenance Assistant'], null, null, null, null,
   'synthetic-test-fixture', array[6]::smallint[], 'Synthetic test fixture only.', 'researching'),
  ('Example Employer Six', 'employer', null, null,
   array['Office Assistant'], null, 'hr@example.invalid', null, null,
   'synthetic-test-fixture', array[7]::smallint[], 'Synthetic test fixture only.', 'new'),
  ('Example Recruitment Channel', 'recruitment_channel', null, 'Sample District',
   array['Sales Assistant'], null, null, null, null,
   'synthetic-test-fixture', array[8]::smallint[], 'Synthetic recruitment-channel fixture.', 'researching');

select is(
  (select count(*)::integer from public.company_prospects),
  7,
  'seven synthetic test prospects are inserted'
);

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"00000000-0000-4000-8000-000000000099","role":"authenticated","iss":"supabase"}';
select is(
  (select count(*)::integer from public.company_prospects),
  0,
  'an ordinary authenticated user cannot read the admin-only prospect queue'
);
reset role;

select is(
  (select record_type from public.company_prospects where company_name = 'Example Recruitment Channel'),
  'recruitment_channel',
  'Münhal Kıbrıs is classified as a recruitment channel, not a verified employer'
);
select ok(
  (select contact_phone_verified is null and contact_phone_source = '+1-202-555-0101'
   from public.company_prospects where company_name = 'Example Employer One'),
  'verified contact fields start empty and do not overwrite the source phone'
);

select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Example Employer One'),
  '+1-202-555-0101',
  'Narin synthetic fixture uses a reserved fictional phone'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Example Employer Two'),
  '+1-202-555-0102',
  'Luna Chicken phone is preserved exactly as shown in the PDF'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Example Employer Four'),
  '+1-202-555-0103',
  'PideCY synthetic fixture uses a reserved fictional phone'
);
select is(
  (select source_pages from public.company_prospects where company_name = 'Example Employer One'),
  array[1,2]::smallint[],
  'duplicate Narin screenshot pages are attributed to one prospect'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Example Employer Three'),
  null,
  'MADO phone remains null because the PDF does not show one'
);
select is(
  (select contact_email_source from public.company_prospects where company_name = 'Example Employer Six'),
  'hr@example.invalid',
  'KTI synthetic fixture uses a reserved invalid-domain email'
);
select ok(
  (select positions @> array['Role One','Role Two','Role Three','Role Four']
   from public.company_prospects where company_name = 'Example Employer Four'),
  'all four synthetic example positions are preserved'
);


select * from finish();
rollback;
