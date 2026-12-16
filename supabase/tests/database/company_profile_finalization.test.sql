begin;

select plan(3);

insert into auth.users (id, email, raw_user_meta_data)
values (
  '86000000-0000-4000-8000-000000000001',
  'empty-company-description@example.test',
  '{"display_name":"Empty Description Owner"}'
);

insert into public.companies (id, name, slug, verification_status)
values (
  '87000000-0000-4000-8000-000000000001',
  'Empty Description Ltd',
  'empty-description-ltd',
  'pending'
);

insert into public.company_members (company_id, user_id, membership_role, status)
values (
  '87000000-0000-4000-8000-000000000001',
  '86000000-0000-4000-8000-000000000001',
  'owner',
  'active'
);

update public.profiles
set account_audience = 'employer'
where id = '86000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"86000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select lives_ok(
  $$select public.finalize_company_profile(
      '87000000-0000-4000-8000-000000000001',
      'Empty Description Ltd',
      '',
      array[]::text[],
      null,
      null,
      null,
      null,
      null,
      null,
      null
    )$$,
  'a company owner can finalize a profile without entering a description'
);

select is(
  (
    select profile_description
    from public.companies
    where id = '87000000-0000-4000-8000-000000000001'
  ),
  '',
  'an omitted profile description is stored as an empty string, not NULL'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where actor_id = '86000000-0000-4000-8000-000000000001'
      and action = 'company.profile.finalized'
      and resource_type = 'company'
      and resource_id = '87000000-0000-4000-8000-000000000001'
  ),
  1,
  'successful finalization still records its audit event'
);

select * from finish();
rollback;
