begin;

-- Test data is transaction-scoped and uses a dedicated identifier range.
delete from public.notification_email_outbox
where notification_id in (
  select notification.id
  from public.notifications as notification
  join public.application_events as event_row on event_row.id = notification.application_event_id
  join public.applications as application on application.id = event_row.application_id
  join public.jobs as job on job.id = application.job_id
  where job.company_id = '87100000-0000-4000-8000-000000000001'
);
delete from public.notifications
where application_event_id in (
  select event_row.id
  from public.application_events as event_row
  join public.applications as application on application.id = event_row.application_id
  join public.jobs as job on job.id = application.job_id
  where job.company_id = '87100000-0000-4000-8000-000000000001'
);
delete from public.application_events
where application_id in (
  select application.id
  from public.applications as application
  join public.jobs as job on job.id = application.job_id
  where job.company_id = '87100000-0000-4000-8000-000000000001'
);
delete from public.applications
where job_id = '87200000-0000-4000-8000-000000000001';
delete from public.jobs
where id = '87200000-0000-4000-8000-000000000001';
delete from public.company_members
where company_id in (
  '87100000-0000-4000-8000-000000000001',
  '87100000-0000-4000-8000-000000000002'
);
delete from public.companies
where id in (
  '87100000-0000-4000-8000-000000000001',
  '87100000-0000-4000-8000-000000000002'
);
delete from auth.users
where id in (
  '87000000-0000-4000-8000-000000000001',
  '87000000-0000-4000-8000-000000000002',
  '87000000-0000-4000-8000-000000000003',
  '87000000-0000-4000-8000-000000000004'
);

select plan(20);

insert into auth.users (
  id, email, email_confirmed_at, raw_user_meta_data
) values
  (
    '87000000-0000-4000-8000-000000000001',
    'owner-candidate@example.test',
    pg_catalog.now(),
    '{"display_name":"Assignment Candidate","account_type":"candidate"}'
  ),
  (
    '87000000-0000-4000-8000-000000000002',
    'owner-employer@example.test',
    pg_catalog.now(),
    '{"display_name":"Verified Employer","account_type":"employer"}'
  ),
  (
    '87000000-0000-4000-8000-000000000003',
    'owner-unverified@example.test',
    null,
    '{"display_name":"Unverified Employer","account_type":"employer"}'
  ),
  (
    '87000000-0000-4000-8000-000000000004',
    'owner-admin@example.test',
    pg_catalog.now(),
    '{"display_name":"Platform Administrator"}'
  );

update public.profiles
set account_audience = 'candidate'
where id = '87000000-0000-4000-8000-000000000001';

update public.profiles
set account_audience = 'employer'
where id in (
  '87000000-0000-4000-8000-000000000002',
  '87000000-0000-4000-8000-000000000003'
);

insert into public.candidate_profiles (user_id)
values ('87000000-0000-4000-8000-000000000001');

insert into public.resumes (
  id, candidate_id, storage_path, original_filename, file_size_bytes, mime_type, status
) values (
  '87300000-0000-4000-8000-000000000001',
  '87000000-0000-4000-8000-000000000001',
  '87000000-0000-4000-8000-000000000001/admin-assignment-test.pdf',
  'admin-assignment-test.pdf',
  1024,
  'application/pdf',
  'uploaded'
);

insert into public.companies (id, name, slug, verification_status)
values
  (
    '87100000-0000-4000-8000-000000000001',
    'Unassigned Application Company',
    'unassigned-application-company',
    'verified'
  ),
  (
    '87100000-0000-4000-8000-000000000002',
    'Unverified Company',
    'unverified-company-owner-test',
    'pending'
  );

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, reviewed_by, reviewed_at,
  published_at, expires_at
) values (
  '87200000-0000-4000-8000-000000000001',
  '87100000-0000-4000-8000-000000000001',
  '87000000-0000-4000-8000-000000000004',
  'Owner Assignment Test Role',
  'owner-assignment-test-role',
  'A sufficiently detailed summary for the owner assignment test.',
  'A sufficiently detailed description for the owner assignment test role.',
  'full_time',
  'remote',
  'published',
  '87000000-0000-4000-8000-000000000004',
  pg_catalog.now(),
  pg_catalog.now(),
  pg_catalog.now() + interval '30 days'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"87000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select set_config(
  'test.assignment_application_id',
  public.apply_to_job(
    '87200000-0000-4000-8000-000000000001',
    'Please consider my application.',
    false,
    '87300000-0000-4000-8000-000000000001'
  )::text,
  true
);

select ok(
  not has_function_privilege(
    'anon',
    'public.admin_assign_company_owner(uuid, text)',
    'EXECUTE'
  ),
  'anonymous visitors cannot assign a company owner'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.admin_list_unassigned_application_companies(text, integer)',
    'EXECUTE'
  ),
  'anonymous visitors cannot list unassigned application companies'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.admin_assign_company_owner(uuid, text)',
    'EXECUTE'
  ),
  'authenticated execution is available for the RPC internal administrator guard'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.admin_list_unassigned_application_companies(text, integer)',
    'EXECUTE'
  ),
  'authenticated execution is available for the RPC internal administrator guard'
);

select throws_ok(
  $$select public.admin_list_unassigned_application_companies(null, 50)$$,
  '42501',
  null,
  'a non-admin candidate cannot inspect the owner assignment queue'
);

select throws_ok(
  $$select public.admin_assign_company_owner(
      '87100000-0000-4000-8000-000000000001',
      'owner-employer@example.test'
    )$$,
  '42501',
  null,
  'a non-admin candidate cannot assign a company owner'
);

reset role;
insert into public.user_roles (user_id, role)
values ('87000000-0000-4000-8000-000000000004', 'platform_admin');

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"87000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}';

select is(
  (public.admin_list_unassigned_application_companies(null, 50) ->> 'totalCount')::integer,
  1,
  'the MFA administrator sees the verified company with an unassigned recent application'
);

select throws_ok(
  $$select public.admin_assign_company_owner(
      '87100000-0000-4000-8000-000000000001',
      'owner-candidate@example.test'
    )$$,
  '22023',
  null,
  'a candidate-only account cannot be assigned as an employer'
);

select throws_ok(
  $$select public.admin_assign_company_owner(
      '87100000-0000-4000-8000-000000000001',
      'not-registered@example.test'
    )$$,
  '22023',
  null,
  'an unregistered public contact address cannot be assigned as an employer'
);

select throws_ok(
  $$select public.admin_assign_company_owner(
      '87100000-0000-4000-8000-000000000001',
      'owner-unverified@example.test'
    )$$,
  '22023',
  null,
  'an employer account with an unverified e-mail cannot be assigned'
);

select is(
  public.admin_assign_company_owner(
    '87100000-0000-4000-8000-000000000001',
    ' OWNER-EMPLOYER@EXAMPLE.TEST '
  ),
  1,
  'the administrator can assign an active employer account to a verified company'
);

select is(
  (
    select count(*)::integer
    from public.company_members as member
    where member.company_id = '87100000-0000-4000-8000-000000000001'
      and member.user_id = '87000000-0000-4000-8000-000000000002'
      and member.membership_role = 'owner'
      and member.status = 'active'
  ),
  1,
  'the target user receives an active owner membership'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.notifications as notification
    join public.application_events as event_row
      on event_row.id = notification.application_event_id
    where notification.user_id = '87000000-0000-4000-8000-000000000002'
      and event_row.application_id = current_setting('test.assignment_application_id')::uuid
  ),
  1,
  'the employer is notified about the recent application created before owner assignment'
);

select is(
  (
    select count(*)::integer
    from public.notification_email_outbox as outbox
    join public.notifications as notification
      on notification.id = outbox.notification_id
    join public.application_events as event_row
      on event_row.id = notification.application_event_id
    where notification.user_id = '87000000-0000-4000-8000-000000000002'
      and event_row.application_id = current_setting('test.assignment_application_id')::uuid
  ),
  1,
  'the employer notification is queued for the transactional email worker'
);

set local role authenticated;

select is(
  public.admin_assign_company_owner(
    '87100000-0000-4000-8000-000000000001',
    'owner-employer@example.test'
  ),
  1,
  'repeating the owner assignment remains safe and idempotent'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.notifications as notification
    join public.application_events as event_row
      on event_row.id = notification.application_event_id
    where notification.user_id = '87000000-0000-4000-8000-000000000002'
      and event_row.application_id = current_setting('test.assignment_application_id')::uuid
  ),
  1,
  'repeating the assignment does not duplicate employer notifications'
);

select is(
  (
    select count(*)::integer
    from public.notification_email_outbox as outbox
    join public.notifications as notification
      on notification.id = outbox.notification_id
    join public.application_events as event_row
      on event_row.id = notification.application_event_id
    where notification.user_id = '87000000-0000-4000-8000-000000000002'
      and event_row.application_id = current_setting('test.assignment_application_id')::uuid
  ),
  1,
  'repeating the assignment does not duplicate email outbox records'
);

set local role authenticated;

select is(
  (public.admin_list_unassigned_application_companies(null, 50) ->> 'totalCount')::integer,
  0,
  'the company leaves the assignment queue once an active owner is linked'
);

select throws_ok(
  $$select public.admin_assign_company_owner(
      '87100000-0000-4000-8000-000000000002',
      'owner-employer@example.test'
    )$$,
  '22023',
  null,
  'an unverified company cannot be assigned'
);

set local "request.jwt.claims" =
  '{"sub":"87000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_list_unassigned_application_companies(null, 50)$$,
  '42501',
  null,
  'a platform administrator without a current AAL2 session cannot list the assignment queue'
);

reset role;
select * from finish();
rollback;
