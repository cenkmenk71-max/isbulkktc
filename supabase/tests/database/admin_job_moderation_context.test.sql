begin;

select plan(9);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('86000000-0000-4000-8000-000000000001', 'moderation-context-admin@example.test', '{"display_name":"Context Admin"}'),
  ('86000000-0000-4000-8000-000000000002', 'moderation-context-aal1@example.test', '{"display_name":"Context AAL1"}'),
  ('86000000-0000-4000-8000-000000000003', 'moderation-context-creator@example.test', '{"display_name":"Moderation Creator"}'),
  ('86000000-0000-4000-8000-000000000004', 'moderation-context-member@example.test', '{"display_name":"Context Member"}');

insert into public.user_roles (user_id, role)
values
  ('86000000-0000-4000-8000-000000000001', 'platform_admin'),
  ('86000000-0000-4000-8000-000000000002', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values (
  '86000000-0000-4000-8000-000000000101',
  'Moderation Context Company',
  'moderation-context-company',
  'pending'
);

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, publication_source, reviewed_by, reviewed_at
)
values
  (
    '86000000-0000-4000-8000-000000000201',
    '86000000-0000-4000-8000-000000000101',
    '86000000-0000-4000-8000-000000000003',
    'Moderation Context Pending Job',
    'moderation-context-pending-job',
    'A sufficiently long summary for the moderation context RPC regression test.',
    'A sufficiently long description for the moderation context RPC regression test.',
    'full_time', 'on_site', 'pending_review', 'platform', null, null
  ),
  (
    '86000000-0000-4000-8000-000000000202',
    '86000000-0000-4000-8000-000000000101',
    '86000000-0000-4000-8000-000000000003',
    'Moderation Context Approved Job',
    'moderation-context-approved-job',
    'A sufficiently long summary for the approved job exclusion regression test.',
    'A sufficiently long description for the approved job exclusion regression test.',
    'full_time', 'on_site', 'approved', 'platform',
    '86000000-0000-4000-8000-000000000001', pg_catalog.now()
  );

select ok(
  not has_function_privilege('anon', 'public.admin_get_job_moderation_context(uuid[])', 'EXECUTE'),
  'anonymous callers cannot execute the private moderation context RPC'
);

select ok(
  has_function_privilege('authenticated', 'public.admin_get_job_moderation_context(uuid[])', 'EXECUTE'),
  'authenticated sessions can reach the internally guarded moderation context RPC'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"86000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select * from public.admin_get_job_moderation_context(array['86000000-0000-4000-8000-000000000201']::uuid[])$$,
  '42501',
  null,
  'an AAL1 platform administrator cannot inspect moderation creator details'
);

set local "request.jwt.claims" =
  '{"sub":"86000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select * from public.admin_get_job_moderation_context(array['86000000-0000-4000-8000-000000000201']::uuid[])$$,
  '42501',
  null,
  'an AAL2 non-admin cannot inspect moderation creator details'
);

set local "request.jwt.claims" =
  '{"sub":"86000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select is(
  (select creator_display_name
   from public.admin_get_job_moderation_context(array['86000000-0000-4000-8000-000000000201']::uuid[])),
  'Moderation Creator',
  'the RPC returns only the creator display name for a pending platform job'
);

select is(
  (select company_verification_status
   from public.admin_get_job_moderation_context(array['86000000-0000-4000-8000-000000000201']::uuid[])),
  'pending',
  'the RPC exposes the company verification state to the moderator'
);

select is(
  (select count(*)::integer
   from public.admin_get_job_moderation_context(array[
     '86000000-0000-4000-8000-000000000201',
     '86000000-0000-4000-8000-000000000202'
   ]::uuid[])),
  1,
  'the RPC excludes approved jobs from the pending moderation context'
);

select is(
  (select count(*)::integer
   from public.admin_get_job_moderation_context(array['86000000-0000-4000-8000-000000000299']::uuid[])),
  0,
  'unknown job IDs return no moderation context'
);

select throws_ok(
  $$select * from public.admin_get_job_moderation_context(pg_catalog.array_fill('86000000-0000-4000-8000-000000000201'::uuid, array[51]))$$,
  '22023',
  null,
  'requests larger than the 50-job queue page are rejected'
);

reset role;
select * from finish();
rollback;
