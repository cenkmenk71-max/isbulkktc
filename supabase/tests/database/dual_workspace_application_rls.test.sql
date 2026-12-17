begin;

select plan(9);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('d1000000-0000-4000-8000-000000000001', 'dual-workspace-candidate@example.test', '{"display_name":"Dual Workspace Candidate","account_type":"candidate"}'),
  ('d1000000-0000-4000-8000-000000000002', 'dual-workspace-employer@example.test', '{"display_name":"Dual Workspace Employer","account_type":"employer"}'),
  ('d1000000-0000-4000-8000-000000000003', 'dual-workspace-admin@example.test', '{"display_name":"Dual Workspace Admin"}'),
  ('d1000000-0000-4000-8000-000000000004', 'dual-workspace-outsider@example.test', '{"display_name":"Dual Workspace Outsider","account_type":"candidate"}');

insert into public.user_roles (user_id, role)
values ('d1000000-0000-4000-8000-000000000003', 'platform_admin');

update public.profiles
set account_audience = 'candidate'
where id in ('d1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000004');

update public.profiles
set account_audience = 'employer'
where id = 'd1000000-0000-4000-8000-000000000002';

insert into public.candidate_profiles (user_id)
values
  ('d1000000-0000-4000-8000-000000000001'),
  ('d1000000-0000-4000-8000-000000000004');

insert into public.resumes (
  id, candidate_id, storage_path, original_filename, file_size_bytes, mime_type, status
)
values (
  'd4000000-0000-4000-8000-000000000001',
  'd1000000-0000-4000-8000-000000000001',
  'd1000000-0000-4000-8000-000000000001/dual-workspace-test.pdf',
  'dual-workspace-test.pdf', 1024, 'application/pdf', 'uploaded'
);

insert into public.companies (id, name, slug, verification_status)
values
  ('d2000000-0000-4000-8000-000000000001','Dual Workspace Member Company','dual-workspace-member-company','verified'),
  ('d2000000-0000-4000-8000-000000000002','Dual Workspace Applicant Company','dual-workspace-applicant-company','verified');

-- The dual identity is an employer member of Company A, not Company B.
-- Membership triggers record its employer workspace without changing the
-- explicitly selected candidate workspace.
insert into public.company_members (company_id, user_id, membership_role)
values
  ('d2000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','owner'),
  ('d2000000-0000-4000-8000-000000000002','d1000000-0000-4000-8000-000000000002','owner');

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, reviewed_by, reviewed_at,
  published_at, expires_at
)
values (
  'd3000000-0000-4000-8000-000000000001',
  'd2000000-0000-4000-8000-000000000002',
  'd1000000-0000-4000-8000-000000000002',
  'Dual Workspace Application Role',
  'dual-workspace-application-role',
  'A sufficiently detailed summary for the dual workspace application test.',
  'A sufficiently detailed description for the dual workspace application test.',
  'full_time','remote','published',
  'd1000000-0000-4000-8000-000000000003',
  pg_catalog.now(),pg_catalog.now() - interval '1 day',pg_catalog.now() + interval '30 days'
);

select ok(
  not exists (select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='applications' and policyname='applications_read_consolidated')
  and exists (select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='applications' and policyname='applications_candidate_read_own')
  and exists (select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='applications' and policyname='applications_company_read_job_applicants')
  and exists (select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='applications' and policyname='applications_platform_admin_read'),
  'application reads are split into candidate, company-member and platform-admin policies'
);

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select set_config(
  'test.dual_workspace_application_id',
  public.apply_to_job(
    'd3000000-0000-4000-8000-000000000001',
    'I am applying while using my candidate workspace.',
    false,
    'd4000000-0000-4000-8000-000000000001'
  )::text,
  true
);

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  1,
  'a dual-workspace user can read their own application in candidate mode'
);

select lives_ok(
  $$select public.activate_user_account_type('employer'::public.account_type)$$,
  'the same identity can switch to its already-active employer workspace'
);

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  0,
  'employer mode cannot inherit candidate ownership access to an application for another company'
);

select lives_ok(
  $$select public.activate_user_account_type('candidate'::public.account_type)$$,
  'the dual identity can switch back to candidate mode'
);

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  1,
  'candidate ownership access is restored only after candidate mode is selected'
);

set local "request.jwt.claims" = '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  1,
  'an active employer member of the owning company can read its applicant'
);

set local "request.jwt.claims" = '{"sub":"d1000000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  0,
  'an unrelated candidate cannot read another users application'
);

set local "request.jwt.claims" = '{"sub":"d1000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select is(
  (select count(*)::integer from public.applications where id=current_setting('test.dual_workspace_application_id')::uuid),
  1,
  'an AAL2 platform administrator retains the separately gated application read path'
);

reset role;
select * from finish();
rollback;
