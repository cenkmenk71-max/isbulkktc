begin;
select plan(23);

insert into auth.users (id,email,raw_user_meta_data) values
 ('8a000000-0000-4000-8000-000000000001','candidate@example.test','{"display_name":"Candidate One","registration_audience":"candidate"}'),
 ('8a000000-0000-4000-8000-000000000002','employer@example.test','{"display_name":"Employer One","registration_audience":"employer"}'),
 ('8a000000-0000-4000-8000-000000000003','legacy@example.test','{"display_name":"Legacy User"}'),
 ('8a000000-0000-4000-8000-000000000004','both@example.test','{"display_name":"Both User","registration_audience":"candidate"}'),
 ('8a000000-0000-4000-8000-000000000005','admin@example.test','{"display_name":"Directory Admin"}');

insert into public.candidate_profiles(user_id) values
 ('8a000000-0000-4000-8000-000000000001'),
 ('8a000000-0000-4000-8000-000000000003');

insert into public.companies(id,name,slug) values
 ('8b000000-0000-4000-8000-000000000001','Account Types Fixture Company','account-types-fixture-company');

insert into public.company_members(company_id,user_id,membership_role,status) values
 ('8b000000-0000-4000-8000-000000000001','8a000000-0000-4000-8000-000000000002','owner','active'),
 ('8b000000-0000-4000-8000-000000000001','8a000000-0000-4000-8000-000000000004','owner','active'),
 ('8b000000-0000-4000-8000-000000000001','8a000000-0000-4000-8000-000000000001','recruiter','active');

insert into public.user_roles(user_id,role)
values('8a000000-0000-4000-8000-000000000005','platform_admin');

select is((select account_type::text from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000001' and account_type='candidate'),'candidate',
  'password registration and candidate profile evidence identify a candidate account');
select is((select account_type::text from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000002' and account_type='employer'),'employer',
  'password registration and owner membership identify an employer account');
select is((select count(*)::integer from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000003'),1,
  'legacy candidate profile evidence is backfilled without inventing employer classification');
select is((select account_type::text from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000003'),'candidate',
  'a legacy candidate profile is recorded as candidate');
select is((select count(*)::integer from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000004'),2,
  'one Auth identity may retain both candidate and employer workspace types');
select ok((select source='password_signup' from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000004' and account_type='candidate'),
  'the first validated registration source is retained for candidate evidence');
select ok((select source='company_owner_membership' from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000004' and account_type='employer'),
  'an owner membership creates employer workspace evidence');
select is((select count(*)::integer from public.user_account_types where user_id='8a000000-0000-4000-8000-000000000001' and account_type='employer'),0,
  'a recruiter membership never implies an employer workspace type');
select ok((select relrowsecurity and relforcerowsecurity from pg_catalog.pg_class where oid='public.user_account_types'::regclass),
  'account type evidence uses enabled and forced row-level security');
select ok(not has_table_privilege('anon','public.user_account_types','SELECT'),
  'anonymous visitors cannot read account type evidence');
select ok(not has_table_privilege('authenticated','public.user_account_types','INSERT')
  and not has_table_privilege('authenticated','public.user_account_types','UPDATE')
  and not has_table_privilege('authenticated','public.user_account_types','DELETE'),
  'authenticated clients cannot write or delete account type evidence directly');

set local role authenticated;
set local "request.jwt.claims"='{"sub":"8a000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select count(*)::integer from public.user_account_types),1,
  'an authenticated user can read only their own account type evidence');
select lives_ok($$select public.activate_user_account_type('employer'::public.account_type)$$,
  'an active user can activate the second workspace under the same Auth identity');
select is((select count(*)::integer from public.user_account_types where user_id=auth.uid()),2,
  'workspace activation adds the second type without creating another user');
select is((select source from public.user_account_types where user_id=auth.uid() and account_type='employer'),'workspace_activation',
  'self-service workspace activation records its source');
reset role;

update public.profiles set status='suspended' where id='8a000000-0000-4000-8000-000000000003';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"8a000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.activate_user_account_type('employer'::public.account_type)$$,'42501',null,
  'a suspended account cannot activate another workspace');
select throws_ok($$select public.admin_list_user_account_types(null,'all',50,0)$$,'42501',null,
  'a non-admin cannot inspect the private directory');
reset role;

set local role authenticated;
set local "request.jwt.claims"='{"sub":"8a000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.admin_list_user_account_types(null,'all',50,0)$$,'42501',null,
  'a platform administrator without aal2 cannot inspect the directory');
set local "request.jwt.claims"='{"sub":"8a000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}';
select is((public.admin_list_user_account_types(null,'both',50,0)->>'total_count')::integer,2,
  'an aal2 platform administrator can filter both-workspace users');
select ok(public.admin_list_user_account_types(null,'both',50,0)->'items'
  @> '[{"user_id":"8a000000-0000-4000-8000-000000000004","classification":"both"}]'::jsonb,
  'the admin directory returns stable identity and both classification');
select is((public.admin_list_user_account_types(null,'all',50,0)->'summary'->>'unclassified')::integer,1,
  'users without registration evidence remain explicitly unclassified');
select is((public.admin_list_user_account_types('both@example.test','all',50,0)->>'total_count')::integer,1,
  'admin search matches account email');
select is(
  (public.admin_list_user_account_types(null,'all',1,0)->'items'->0->>'user_id'),
  '8a000000-0000-4000-8000-000000000001',
  'account directory pagination is stable by registration time and user id'
);
reset role;
select * from finish();
rollback;
