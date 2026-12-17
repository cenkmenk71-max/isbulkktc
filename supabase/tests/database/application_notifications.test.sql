begin;

-- Transactional fixture isolation: remove only this suite's fixed FK graph
-- if a previous interrupted run left it behind. The outer rollback restores
-- any pre-existing rows outside this suite.
delete from public.notification_email_outbox
where notification_id in (
  select n.id
  from public.notifications as n
  join public.application_events as e on e.id = n.application_event_id
  join public.applications as a on a.id = e.application_id
  join public.jobs as j on j.id = a.job_id
  where j.company_id = '81000000-0000-4000-8000-000000000001'
);
delete from public.notifications
where application_event_id in (
  select e.id
  from public.application_events as e
  join public.applications as a on a.id = e.application_id
  join public.jobs as j on j.id = a.job_id
  where j.company_id = '81000000-0000-4000-8000-000000000001'
);
delete from public.application_events
where application_id in (
  select a.id
  from public.applications as a
  join public.jobs as j on j.id = a.job_id
  where j.company_id = '81000000-0000-4000-8000-000000000001'
);
delete from public.applications
where job_id in (
  select id from public.jobs
  where company_id = '81000000-0000-4000-8000-000000000001'
);
delete from public.jobs
where company_id = '81000000-0000-4000-8000-000000000001';
delete from public.company_members
where company_id = '81000000-0000-4000-8000-000000000001';
delete from public.companies
where id = '81000000-0000-4000-8000-000000000001';
delete from auth.users
where id in (
  '80000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000002',
  '80000000-0000-4000-8000-000000000003'
)
or email in (
  'candidate@example.test',
  'recruiter@example.test',
  'outsider@example.test'
);

select plan(25);

insert into auth.users (
  id, email, email_confirmed_at, raw_user_meta_data
) values
  (
    '80000000-0000-4000-8000-000000000001',
    'candidate@example.test',
    pg_catalog.now(),
    '{"display_name":"Candidate One"}'
  ),
  (
    '80000000-0000-4000-8000-000000000002',
    'recruiter@example.test',
    pg_catalog.now(),
    '{"display_name":"Recruiter One"}'
  ),
  (
    '80000000-0000-4000-8000-000000000003',
    'outsider@example.test',
    pg_catalog.now(),
    '{"display_name":"Unrelated User"}'
  );

update public.profiles
set account_audience = 'candidate'
where id = '80000000-0000-4000-8000-000000000001';

update public.profiles
set account_audience = 'employer'
where id = '80000000-0000-4000-8000-000000000002';

insert into public.candidate_profiles (user_id)
values ('80000000-0000-4000-8000-000000000001');

insert into public.resumes (
  id, candidate_id, storage_path, original_filename, file_size_bytes, mime_type, status
)
values (
  '83000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000001/notification-test.pdf',
  'notification-test.pdf', 1024, 'application/pdf', 'uploaded'
);

insert into public.companies (id, name, slug, verification_status)
values (
  '81000000-0000-4000-8000-000000000001',
  'Notification Test Company',
  'notification-test-company',
  'verified'
);

insert into public.company_members (company_id, user_id, membership_role)
values (
  '81000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000002',
  'recruiter'
);

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, reviewed_by, reviewed_at,
  published_at, expires_at
) values (
  '82000000-0000-4000-8000-000000000001',
  '81000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000002',
  'Notification Test Role',
  'notification-test-role',
  'A sufficiently detailed summary for this notification test role.',
  'A sufficiently detailed description for this notification test role and its applicants.',
  'full_time',
  'remote',
  'published',
  '80000000-0000-4000-8000-000000000002',
  pg_catalog.now(),
  pg_catalog.now() - interval '1 day',
  pg_catalog.now() + interval '30 days'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated"}';

select set_config(
  'test.application_id',
  public.apply_to_job(
    '82000000-0000-4000-8000-000000000001',
    'I would like to apply.',
    true,
    '83000000-0000-4000-8000-000000000001'
  )::text,
  true
);

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = (select auth.uid())),
  1,
  'the candidate receives an in-app confirmation after application submission'
);

select is(
  (select event_type
   from public.list_my_application_notifications()
   limit 1),
  'submitted',
  'application confirmation is linked to an auditable submission event'
);

select throws_ok(
  $$select public.get_application_contact_email(
      current_setting('test.application_id')::uuid
    )$$,
  '42501',
  null,
  'a candidate cannot use the employer-only contact lookup'
);

select ok(
  not has_table_privilege(
    'authenticated',
    'public.application_contact_shares',
    'SELECT'
  ),
  'private contact snapshots have no direct authenticated table grant'
);

set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = (select auth.uid())),
  1,
  'the employer receives an in-app notification for a new application'
);

select is(
  (select count(*)::integer from public.list_company_applications(
    '81000000-0000-4000-8000-000000000001'
  )),
  1,
  'an authorized company recruiter can see the application inbox'
);

select is(
  public.get_application_contact_email(
    current_setting('test.application_id')::uuid
  ),
  'candidate@example.test',
  'the employer can access the candidate email after explicit application consent'
);

select is(
  public.mark_application_viewed(
    current_setting('test.application_id')::uuid
  ) is not null,
  true,
  'opening the application records its first employer view'
);

set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '80000000-0000-4000-8000-000000000001'),
  2,
  'the candidate receives a separate viewed notification'
);

set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select application_status
   from public.get_company_application_detail(
     current_setting('test.application_id')::uuid
   )),
  'submitted',
  'the authorized employer can load the application detail'
);

select lives_ok(
  $$select public.transition_application(
      current_setting('test.application_id')::uuid,
      'reviewing'
    )$$,
  'the employer can make a permitted application status transition'
);

set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '80000000-0000-4000-8000-000000000001'),
  3,
  'the candidate receives a notification when the employer updates status'
);

select is(
  (select application_status
   from public.list_my_applications()),
  'reviewing',
  'the candidate can track the latest application status'
);

set local "request.jwt.claims" =
  '{"sub":"80000000-0000-4000-8000-000000000003","role":"authenticated"}';

select throws_ok(
  $$select public.mark_application_viewed(
      current_setting('test.application_id')::uuid
    )$$,
  '42501',
  null,
  'an employer cannot mark another company application as viewed'
);

select throws_ok(
  $$select public.get_company_application_detail(
      current_setting('test.application_id')::uuid
    )$$,
  '42501',
  null,
  'an unrelated employer cannot read application details or contact data'
);

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '80000000-0000-4000-8000-000000000002'),
  0,
  'an unrelated user cannot read the company notification'
);

select ok(
  not has_table_privilege(
    'authenticated',
    'public.notification_email_outbox',
    'SELECT'
  ),
  'application email queue has no authenticated table access'
);

select throws_ok(
  $$select * from public.claim_notification_email_outbox(20)$$,
  '42501',
  null,
  'authenticated users cannot claim email outbox work'
);

select throws_ok(
  $$select public.finish_notification_email(
      gen_random_uuid(),
      'untrusted-message-id',
      null
    )$$,
  '42501',
  null,
  'authenticated users cannot mark email outbox work as sent'
);

reset role;
set local "request.jwt.claims" = '{"role":"anon"}';
set local role anon;

select throws_ok(
  $$select * from public.claim_notification_email_outbox(20)$$,
  '42501',
  null,
  'anonymous users cannot claim email outbox work'
);

select throws_ok(
  $$select public.finish_notification_email(
      gen_random_uuid(),
      'untrusted-message-id',
      null
    )$$,
  '42501',
  null,
  'anonymous users cannot mark email outbox work as sent'
);

reset role;
update auth.users
set email_confirmed_at = null
where id = '80000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" =
  '{"role":"service_role","iss":"supabase"}';
set local role service_role;

select is(
  (select count(*)::integer
   from public.claim_notification_email_outbox(20)),
  3,
  'the service worker claims notifications only for verified email recipients'
);

select is(
  (select count(*)::integer
   from public.notification_email_outbox as o
   join public.notifications as n on n.id = o.notification_id
   where n.user_id = '80000000-0000-4000-8000-000000000002'
     and o.attempt_count = 0
     and o.claimed_at is null),
  1,
  'unverified recipients do not consume retries or become stuck as claimed'
);

-- A permanently failing row must eventually be abandoned. The three earlier
-- versions of claim_notification_email_outbox all carried `attempt_count < 10`;
-- 20261022134000 dropped it, letting a dead letter be claimed and retried (one
-- billed Resend call each time) forever.
reset role;
update public.notification_email_outbox
set attempt_count = 10,
    next_attempt_at = pg_catalog.now(),
    claimed_at = null,
    sent_at = null;
set local "request.jwt.claims" = '{"role":"service_role","iss":"supabase"}';
set local role service_role;

select is(
  (select count(*)::integer
   from public.claim_notification_email_outbox(20)),
  0,
  'a row at the retry ceiling is not claimed again'
);

reset role;
update public.notification_email_outbox
set attempt_count = 9,
    next_attempt_at = pg_catalog.now(),
    claimed_at = null,
    sent_at = null;
set local "request.jwt.claims" = '{"role":"service_role","iss":"supabase"}';
set local role service_role;

select ok(
  (select count(*)::integer
   from public.claim_notification_email_outbox(20)) > 0,
  'a row below the retry ceiling is still claimed'
);

reset role;
select * from finish();
rollback;
