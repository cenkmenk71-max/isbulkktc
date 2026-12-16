begin;

delete from public.jobs
where id in (
  '99000000-0000-4000-8000-000000000101',
  '99000000-0000-4000-8000-000000000102',
  '99000000-0000-4000-8000-000000000103'
);
delete from public.company_members
where user_id = '99000000-0000-4000-8000-000000000001';
delete from public.companies
where id = '99000000-0000-4000-8000-000000000201';
delete from auth.users
where id = '99000000-0000-4000-8000-000000000001';

select plan(8);

insert into auth.users (id, email, raw_user_meta_data)
values (
  '99000000-0000-4000-8000-000000000001',
  'job-source-guard@example.test',
  '{"display_name":"Job Source Guard Owner"}'
);

insert into public.companies (id, name, slug, verification_status)
values (
  '99000000-0000-4000-8000-000000000201',
  'Source Guard Test Company',
  'source-guard-test-company',
  'verified'
);

insert into public.company_members (company_id, user_id, membership_role, status)
values (
  '99000000-0000-4000-8000-000000000201',
  '99000000-0000-4000-8000-000000000001',
  'owner',
  'active'
);

update public.profiles
set account_audience = 'employer'
where id = '99000000-0000-4000-8000-000000000001';

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, publication_source, reviewed_by, reviewed_at,
  published_at, expires_at
)
values
  (
    '99000000-0000-4000-8000-000000000101',
    '99000000-0000-4000-8000-000000000201',
    '99000000-0000-4000-8000-000000000001',
    'Platform Draft Position',
    'platform-draft-position',
    'A sufficiently long summary for the platform draft regression test.',
    'A sufficiently long description for the platform-owned draft job update policy regression test.',
    'full_time', 'on_site', 'draft', 'platform', null, null, null, null
  ),
  (
    '99000000-0000-4000-8000-000000000102',
    '99000000-0000-4000-8000-000000000201',
    '99000000-0000-4000-8000-000000000001',
    'Platform Rejected Position',
    'platform-rejected-position',
    'A sufficiently long summary for the rejected platform job regression test.',
    'A sufficiently long description for the platform-owned rejected job update policy regression test.',
    'full_time', 'hybrid', 'rejected', 'platform',
    '99000000-0000-4000-8000-000000000001', now(), null, null
  ),
  (
    '99000000-0000-4000-8000-000000000103',
    '99000000-0000-4000-8000-000000000201',
    null,
    'Source Published Position',
    'source-published-position',
    'A sufficiently long summary for the source listing update boundary regression test.',
    'A sufficiently long description for the source imported published listing policy regression test.',
    'full_time', 'on_site', 'published', 'source_site',
    null, null,
    now(), now() + interval '30 days'
  );

select ok(
  coalesce((
    select qual like '%publication_source%' and qual like '%platform%'
    from pg_policies
    where schemaname = 'public'
      and tablename = 'jobs'
      and policyname = 'jobs_company_update_editable'
  ), false),
  'the employer UPDATE USING policy explicitly restricts provenance to platform listings'
);

select ok(
  coalesce((
    select with_check like '%publication_source%' and with_check like '%platform%'
    from pg_policies
    where schemaname = 'public'
      and tablename = 'jobs'
      and policyname = 'jobs_company_update_editable'
  ), false),
  'the employer UPDATE WITH CHECK policy preserves platform provenance'
);

select ok(
  not has_column_privilege('authenticated', 'public.jobs', 'publication_source', 'UPDATE'),
  'authenticated company members cannot directly change publication_source'
);

select ok(
  not has_column_privilege('authenticated', 'public.jobs', 'company_id', 'UPDATE'),
  'authenticated company members cannot directly reassign a job to another company'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select lives_ok(
  $$update public.jobs
    set title = 'Updated Platform Draft Position'
    where id = '99000000-0000-4000-8000-000000000101'$$,
  'an active company owner can edit a platform-created draft'
);

reset role;

select is(
  (select title from public.jobs where id = '99000000-0000-4000-8000-000000000101'),
  'Updated Platform Draft Position',
  'the platform draft edit is persisted'
);

set local role authenticated;

select lives_ok(
  $$update public.jobs
    set title = 'Updated Platform Rejected Position'
    where id = '99000000-0000-4000-8000-000000000102'$$,
  'an active company owner can edit a platform-created rejected job'
);

reset role;

select is(
  (select title from public.jobs where id = '99000000-0000-4000-8000-000000000102'),
  'Updated Platform Rejected Position',
  'the platform rejected-job edit is persisted'
);

select * from finish();
rollback;
