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

select is(
  (select count(*)::integer from public.company_prospects),
  7,
  'the seven distinct PDF prospects are seeded once'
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
  (select record_type from public.company_prospects where company_name = 'Münhal Kıbrıs'),
  'recruitment_channel',
  'Münhal Kıbrıs is classified as a recruitment channel, not a verified employer'
);
select ok(
  (select contact_phone_verified is null and contact_phone_source = '0548 895 30 33'
   from public.company_prospects where company_name = 'Narin Eatery'),
  'verified contact fields start empty and do not overwrite the source phone'
);

select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Narin Eatery'),
  '0548 895 30 33',
  'Narin phone is preserved exactly as shown in the PDF'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'Luna Chicken'),
  '0555 027 31 31',
  'Luna Chicken phone is preserved exactly as shown in the PDF'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'PideCY'),
  '+90 548 877 4141',
  'PideCY phone is preserved exactly as shown in the PDF'
);
select is(
  (select source_pages from public.company_prospects where company_name = 'Narin Eatery'),
  array[1,2,9]::smallint[],
  'duplicate Narin screenshot pages are attributed to one prospect'
);
select is(
  (select contact_phone_source from public.company_prospects where company_name = 'MADO'),
  null,
  'MADO phone remains null because the PDF does not show one'
);
select is(
  (select contact_email_source from public.company_prospects where company_name = 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)'),
  'info@kti-koop.com',
  'KTI-KOOP email is preserved exactly as shown in the PDF'
);
select ok(
  (select positions @> array['Paketçi','Temizlik Personeli','Kebap Ustası','Fırıncı']
   from public.company_prospects where company_name = 'PideCY'),
  'all four PideCY positions from the PDF are preserved'
);


select * from finish();
rollback;
