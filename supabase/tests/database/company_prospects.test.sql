begin;
select plan(12);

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
  not has_table_privilege('authenticated', 'public.company_prospects', 'SELECT'),
  'authenticated users have no table-level read grant; RLS alone does not expose rows'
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
select is(
  (select count(*)::integer from public.company_prospects),
  7,
  'the seven distinct PDF prospects are seeded once'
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

select * from finish();
rollback;
