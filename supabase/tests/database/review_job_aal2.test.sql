begin;

delete from public.audit_logs
where resource_id in (
  '98000000-0000-4000-8000-000000000101',
  '98000000-0000-4000-8000-000000000102',
  '98000000-0000-4000-8000-000000000103'
);
delete from public.jobs
where id in (
  '98000000-0000-4000-8000-000000000101',
  '98000000-0000-4000-8000-000000000102',
  '98000000-0000-4000-8000-000000000103'
);
delete from public.user_roles
where user_id in (
  '98000000-0000-4000-8000-000000000001',
  '98000000-0000-4000-8000-000000000002',
  '98000000-0000-4000-8000-000000000003'
);
delete from public.companies
where id = '98000000-0000-4000-8000-000000000201';
delete from auth.users
where id in (
  '98000000-0000-4000-8000-000000000001',
  '98000000-0000-4000-8000-000000000002',
  '98000000-0000-4000-8000-000000000003'
);

select plan(14);

insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '98000000-0000-4000-8000-000000000001',
    'aal1-moderator@example.test',
    '{"display_name":"AAL1 Moderator"}'
  ),
  (
    '98000000-0000-4000-8000-000000000002',
    'aal2-moderator@example.test',
    '{"display_name":"AAL2 Moderator"}'
  ),
  (
    '98000000-0000-4000-8000-000000000003',
    'aal2-non-admin@example.test',
    '{"display_name":"AAL2 Non Admin"}'
  );

insert into public.user_roles (user_id, role)
values
  ('98000000-0000-4000-8000-000000000001', 'platform_admin'),
  ('98000000-0000-4000-8000-000000000002', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values (
  '98000000-0000-4000-8000-000000000201',
  'Job Moderation MFA Test Company',
  'job-moderation-mfa-test-company',
  'verified'
);

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, publication_source
)
values
  (
    '98000000-0000-4000-8000-000000000101',
    '98000000-0000-4000-8000-000000000201',
    '98000000-0000-4000-8000-000000000001',
    'AAL1 Moderation Job',
    'aal1-moderation-job',
    'A sufficiently long summary for the first direct moderation authorization test.',
    'A sufficiently long description for the AAL1 direct job moderation authorization regression test.',
    'full_time', 'on_site', 'pending_review', 'platform'
  ),
  (
    '98000000-0000-4000-8000-000000000102',
    '98000000-0000-4000-8000-000000000201',
    '98000000-0000-4000-8000-000000000002',
    'AAL2 Approval Job',
    'aal2-approval-job',
    'A sufficiently long summary for the AAL2 approval direct RPC authorization test.',
    'A sufficiently long description for the AAL2 approval job moderation RPC regression test.',
    'full_time', 'on_site', 'pending_review', 'platform'
  ),
  (
    '98000000-0000-4000-8000-000000000103',
    '98000000-0000-4000-8000-000000000201',
    '98000000-0000-4000-8000-000000000002',
    'AAL2 Rejection Job',
    'aal2-rejection-job',
    'A sufficiently long summary for the AAL2 rejection direct RPC authorization test.',
    'A sufficiently long description for the AAL2 rejection job moderation RPC regression test.',
    'full_time', 'hybrid', 'pending_review', 'platform'
  );

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"98000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.review_job(
    '98000000-0000-4000-8000-000000000101',
    'approved',
    null
  )$$,
  '42501',
  null,
  'a platform administrator at AAL1 cannot call the moderation RPC'
);

reset role;

select is(
  (select status from public.jobs where id = '98000000-0000-4000-8000-000000000101'),
  'pending_review',
  'the AAL1 rejection leaves the job pending'
);

select is(
  (select count(*)::integer from public.audit_logs
   where resource_id = '98000000-0000-4000-8000-000000000101'
     and action = 'job.moderated'),
  0,
  'the AAL1 rejection creates no moderation audit entry'
);

select ok(
  (select reviewed_by is null and reviewed_at is null
   from public.jobs
   where id = '98000000-0000-4000-8000-000000000101'),
  'the AAL1 rejection writes no review metadata'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"98000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $$select public.review_job(
    '98000000-0000-4000-8000-000000000102',
    'approved',
    null
  )$$,
  'an active platform administrator at AAL2 can approve a pending job'
);

reset role;

select is(
  (select status from public.jobs where id = '98000000-0000-4000-8000-000000000102'),
  'approved',
  'the AAL2 approval is persisted'
);

select is(
  (select count(*)::integer from public.audit_logs
   where resource_id = '98000000-0000-4000-8000-000000000102'
     and action = 'job.moderated'),
  1,
  'the AAL2 approval creates exactly one moderation audit entry'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"98000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $$select public.review_job(
    '98000000-0000-4000-8000-000000000103',
    'rejected',
    'Please revise the job details.'
  )$$,
  'an active platform administrator at AAL2 can reject with a review note'
);

reset role;

select is(
  (select status from public.jobs where id = '98000000-0000-4000-8000-000000000103'),
  'rejected',
  'the AAL2 rejection is persisted'
);

select is(
  (select moderation_note from public.jobs where id = '98000000-0000-4000-8000-000000000103'),
  'Please revise the job details.',
  'the moderation rejection note is retained'
);

select is(
  (select count(*)::integer from public.audit_logs
   where resource_id = '98000000-0000-4000-8000-000000000103'
     and action = 'job.moderated'),
  1,
  'the AAL2 rejection creates exactly one moderation audit entry'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"98000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.review_job(
    '98000000-0000-4000-8000-000000000101',
    'approved',
    null
  )$$,
  '42501',
  null,
  'AAL2 without the platform administrator role cannot moderate jobs'
);

reset role;

select is(
  (select status from public.jobs where id = '98000000-0000-4000-8000-000000000101'),
  'pending_review',
  'a non-admin AAL2 call leaves the job pending'
);

select is(
  (select count(*)::integer from public.audit_logs
   where resource_id = '98000000-0000-4000-8000-000000000101'
     and action = 'job.moderated'),
  0,
  'a non-admin AAL2 call creates no moderation audit entry'
);

select * from finish();
rollback;
