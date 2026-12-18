begin;

select plan(32);

insert into auth.users (
  id, email, email_confirmed_at, raw_user_meta_data
) values
  (
    'b8000000-0000-4000-8000-000000000001',
    'delivery-admin@example.test',
    pg_catalog.now(),
    '{"display_name":"Delivery Admin"}'
  ),
  (
    'b8000000-0000-4000-8000-000000000002',
    'delivery-candidate@example.test',
    pg_catalog.now(),
    '{"display_name":"Delivery Candidate"}'
  ),
  (
    'b8000000-0000-4000-8000-000000000003',
    'delivery-other-candidate@example.test',
    pg_catalog.now(),
    '{"display_name":"Other Candidate"}'
  ),
  (
    'b8000000-0000-4000-8000-000000000004',
    'delivery-employer@example.test',
    pg_catalog.now(),
    '{"display_name":"Normal Employer"}'
  );

update public.profiles
set account_audience = 'candidate'
where id in (
  'b8000000-0000-4000-8000-000000000002',
  'b8000000-0000-4000-8000-000000000003'
);

update public.profiles
set account_audience = 'employer'
where id = 'b8000000-0000-4000-8000-000000000004';

insert into public.candidate_profiles (user_id)
values
  ('b8000000-0000-4000-8000-000000000002'),
  ('b8000000-0000-4000-8000-000000000003');

insert into public.user_roles (user_id, role)
values ('b8000000-0000-4000-8000-000000000001', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values
  (
    'b8100000-0000-4000-8000-000000000001',
    'Admin Delivery Unverified Company',
    'admin-delivery-unverified-company',
    'pending'
  ),
  (
    'b8100000-0000-4000-8000-000000000002',
    'Normal Employer Delivery Company',
    'normal-employer-delivery-company',
    'verified'
  ),
  (
    'b8100000-0000-4000-8000-000000000003',
    'Verified Company Without Owner',
    'verified-company-without-owner-delivery',
    'verified'
  );

insert into public.company_members (
  company_id, user_id, membership_role, status
) values (
  'b8100000-0000-4000-8000-000000000002',
  'b8000000-0000-4000-8000-000000000004',
  'owner',
  'active'
);

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, admin_published, admin_application_delivery,
  application_contact_email, reviewed_by, reviewed_at, published_at, expires_at
) values
  (
    'b8200000-0000-4000-8000-000000000001',
    'b8100000-0000-4000-8000-000000000001',
    'b8000000-0000-4000-8000-000000000001',
    'Manual Admin Published Role',
    'manual-admin-delivery-role',
    'A sufficiently detailed summary for the manual admin delivery test role.',
    'A sufficiently detailed description for the manual admin delivery test role.',
    'full_time', 'remote', 'published', true, true,
    'hr-admin@example.test',
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000002',
    'b8100000-0000-4000-8000-000000000001',
    'b8000000-0000-4000-8000-000000000001',
    'Legacy Admin Application Role',
    'legacy-admin-application-delivery-role',
    'A sufficiently detailed summary for the legacy admin application role.',
    'A sufficiently detailed description for the legacy admin application role.',
    'full_time', 'remote', 'published', true, false,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000003',
    'b8100000-0000-4000-8000-000000000001',
    'b8000000-0000-4000-8000-000000000001',
    'Normal Unverified Role',
    'normal-unverified-delivery-role',
    'A sufficiently detailed summary for the normal unverified role.',
    'A sufficiently detailed description for the normal unverified role.',
    'full_time', 'remote', 'published', false, false,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000004',
    'b8100000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000004',
    'Normal Employer Role',
    'normal-employer-delivery-role',
    'A sufficiently detailed summary for the normal employer delivery role.',
    'A sufficiently detailed description for the normal employer delivery role.',
    'full_time', 'remote', 'published', false, false,
    null,
    'b8000000-0000-4000-8000-000000000004', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000005',
    'b8100000-0000-4000-8000-000000000003',
    'b8000000-0000-4000-8000-000000000001',
    'Approved Manual Role',
    'approved-manual-delivery-role',
    'A sufficiently detailed summary for the approved manual job.',
    'A sufficiently detailed description for the approved manual job.',
    'full_time', 'remote', 'approved', false, false,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    null, null
  );

insert into public.resumes (
  id, candidate_id, storage_path, original_filename, file_size_bytes, mime_type, status
) values
  (
    'b8300000-0000-4000-8000-000000000001',
    'b8000000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000002/resume-one.pdf',
    'resume-one.pdf', 1024, 'application/pdf', 'uploaded'
  ),
  (
    'b8300000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000003',
    'b8000000-0000-4000-8000-000000000003/resume-two.pdf',
    'resume-two.pdf', 1024, 'application/pdf', 'parsed'
  );

insert into public.applications (
  id, job_id, candidate_id, cover_letter, status, resume_id
) values (
  'b8400000-0000-4000-8000-000000000001',
  'b8200000-0000-4000-8000-000000000002',
  'b8000000-0000-4000-8000-000000000002',
  'A historical application without a CV.',
  'submitted',
  null
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_list_application_delivery_jobs(100)$$,
  '42501',
  null,
  'a candidate cannot see the admin application delivery queue'
);

select throws_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000002',
      'hr-legacy@example.test'
    )$$,
  '42501',
  null,
  'a candidate cannot configure an employer delivery recipient'
);

select throws_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000003',
      'Normal job on an unverified company.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  '22023',
  null,
  'a normal employer listing cannot bypass company verification'
);

select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000004',
      'Normal employer job uses company membership delivery.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  'a normal verified employer listing with an active owner accepts the candidate application'
);

select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000001',
      'A candidate applies to an admin-managed unverified listing.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  'an admin-published listing from an unverified company accepts a CV-backed application when its recipient is configured'
);

reset role;
select is(
  (select count(*)::integer
   from public.direct_application_email_outbox
   where application_id = (
     select id from public.applications
     where job_id = 'b8200000-0000-4000-8000-000000000001'
       and candidate_id = 'b8000000-0000-4000-8000-000000000002'
   )
     and recipient_email = 'hr-admin@example.test'
  ),
  1,
  'admin-managed application queues its private CV for the explicitly configured employer recipient'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000002',
      'Admin listing without a configured recipient.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$,
  '22023',
  null,
  'legacy admin-published listings without a recipient cannot accept a new application'
);

reset role;
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select ok(
  (public.admin_list_application_delivery_jobs(100) ->> 'totalCount')::integer >= 2,
  'an MFA administrator sees admin-published and legacy application delivery jobs'
);

select is(
  public.admin_update_job_application_contact(
    'b8200000-0000-4000-8000-000000000002',
    ' HR-LEGACY@EXAMPLE.TEST '
  ) ->> 'queued',
  '0',
  'configuring the legacy recipient does not invent or attach a missing CV'
);

select is(
  (
    public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000002',
      'hr-legacy@example.test'
    ) ->> 'withoutResume'
  ),
  '1',
  'the admin receives an exact count of old applications with no CV'
);

select is(
  (select application_contact_email
   from public.jobs
   where id = 'b8200000-0000-4000-8000-000000000002'),
  'hr-legacy@example.test',
  'the job-scoped employer recipient is saved on the platform listing'
);

select throws_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000004',
      'different@example.test'
    )$$,
  '42501',
  null,
  'an active normal employer membership cannot be diverted to the admin direct-mail path'
);

select lives_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000005',
      'hr-approved@example.test'
    )$$,
  'an approved platform listing can receive an admin-selected recipient before publication'
);

select throws_ok(
  $$select public.admin_bulk_create_jobs(
    '[{"companyId":"b8100000-0000-4000-8000-000000000001","title":"Manual Test Job Missing Delivery","slug":"manual-test-job-missing-delivery","summary":"A sufficiently detailed summary for this manual admin listing.","description":"A sufficiently detailed description for the manual admin listing creation test."}]'::jsonb
    )$$,
  '22023',
  null,
  'admin bulk-created listings cannot be created without an application delivery email'
);

select lives_ok(
  $$select public.admin_bulk_create_jobs(
    '[{"companyId":"b8100000-0000-4000-8000-000000000001","title":"Manual Test Job With Delivery","slug":"manual-test-job-with-delivery","summary":"A sufficiently detailed summary for this manual admin listing.","description":"A sufficiently detailed description for the manual admin listing creation test.","jobType":"full_time","workplaceMode":"on_site","district":"Girne","applicationContactEmail":"jobs-admin@example.test"}]'::jsonb
    )$$,
  'admin bulk job creation accepts a valid recipient address'
);

select is(
  (
    select application_contact_email
    from public.jobs
    where slug = 'manual-test-job-with-delivery'
  ),
  'jobs-admin@example.test',
  'admin bulk-created jobs persist the explicitly selected delivery recipient'
);

select is(
  (
    select admin_application_delivery
    from public.jobs
    where slug = 'manual-test-job-with-delivery'
  ),
  true,
  'admin bulk-created jobs are marked for direct employer delivery'
);

select lives_ok(
  $$select public.admin_publish_approved_job('b8200000-0000-4000-8000-000000000005' )$$,
  'an MFA administrator can publish an approved listing once a direct recipient is configured'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select is(
  public.attach_resume_to_application(
    'b8400000-0000-4000-8000-000000000001',
    'b8300000-0000-4000-8000-000000000001'
  ),
  true,
  'the candidate can attach their own uploaded CV to an older application'
);

select is(
  (
    select resume_id
    from public.applications
    where id = 'b8400000-0000-4000-8000-000000000001'
  ),
  'b8300000-0000-4000-8000-000000000001',
  'the legacy application retains the candidate-owned CV reference'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox
    where application_id = 'b8400000-0000-4000-8000-000000000001'
      and recipient_email = 'hr-legacy@example.test'
  ),
  1,
  'attaching the CV queues the older application for the explicit employer recipient'
);

select throws_ok(
  $$select public.attach_resume_to_application(
      'b8400000-0000-4000-8000-000000000001',
      'b8300000-0000-4000-8000-000000000002'
    )$$,
  '22023',
  null,
  'a candidate cannot attach a CV belonging to another candidate'
);

select throws_ok(
  $$select public.attach_resume_to_application(
      'b8400000-0000-4000-8000-000000000001',
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  '22023',
  null,
  'an already-completed CV attachment cannot be changed through the legacy flow'
);

select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000001',
      'I would like to apply to the admin-managed position.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  'a candidate can apply to an admin-published listing for an unverified company when a recipient is configured'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox
    where recipient_email = 'hr-admin@example.test'
  ),
  1,
  'a new application to an admin listing is routed directly to the configured employer email'
);

select ok(
  not has_table_privilege('authenticated', 'public.direct_application_email_outbox', 'SELECT'),
  'authenticated users cannot read direct employer CV delivery records'
);

select throws_ok(
  $$select * from public.claim_direct_application_email_outbox(20)$$,
  '42501',
  null,
  'authenticated users cannot claim private employer CV delivery jobs'
);

select throws_ok(
  $$select public.record_application_email_delivery_event(
      'untrusted-provider-id',
      'email.delivered'
    )$$,
  '42501',
  null,
  'authenticated users cannot forge provider delivery receipts'
);

reset role;
set local "request.jwt.claims" =
  '{"role":"service_role","iss":"supabase"}';
set local role service_role;

select is(
  (select count(*)::integer from public.claim_direct_application_email_outbox(20)),
  2,
  'the service worker claims only the two CV-bearing direct employer messages'
);

select set_config(
  'test.direct_delivery_outbox_id',
  (
    select id::text
    from public.direct_application_email_outbox
    where application_id = 'b8400000-0000-4000-8000-000000000001'
  ),
  true
);

select public.finish_direct_application_email(
  current_setting('test.direct_delivery_outbox_id')::uuid,
  'resend-direct-test-id',
  null
);

select is(
  public.record_application_email_delivery_event(
    'resend-direct-test-id',
    'email.delivered'
  ),
  1,
  'a Resend delivered event updates the direct application delivery record'
);

reset role;
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select is(
  (
    select employer_delivery_status
    from public.list_my_applications()
    where application_id = 'b8400000-0000-4000-8000-000000000001'
  ),
  'delivered',
  'the candidate dashboard reports delivered only after the Resend delivery webhook'
);

select is(
  (
    public.get_public_job_details('manual-admin-delivery-role')
      ->> 'application_contact_email'
  ),
  null,
  'the candidate-facing job detail never exposes the admin-only recipient address'
);

reset role;
select * from finish();
rollback;
