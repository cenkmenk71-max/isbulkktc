begin;

select plan(86);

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
  ),
  (
    'b8100000-0000-4000-8000-000000000004',
    'Public Phone Only Company',
    'public-phone-only-company',
    'pending'
  );

update public.companies
set public_email = 'recruiting-public@example.test'
where id = 'b8100000-0000-4000-8000-000000000003';

update public.companies
set phone = '+90 533 999 88 77'
where id = 'b8100000-0000-4000-8000-000000000004';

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
    null,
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
  ),
  (
    'b8200000-0000-4000-8000-000000000006',
    'b8100000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000001',
    'Admin Published Role With Employer Owner',
    'admin-published-role-with-owner',
    'A sufficiently detailed summary for an admin-published role with an active owner.',
    'A sufficiently detailed description for an admin-published role with an active owner.',
    'full_time', 'remote', 'published', true, true,
    'must-not-send-direct@example.test',
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000007',
    'b8100000-0000-4000-8000-000000000004',
    'b8000000-0000-4000-8000-000000000001',
    'WhatsApp Only Admin Role',
    'whatsapp-only-admin-role',
    'A sufficiently detailed summary for a WhatsApp-only admin listing.',
    'A sufficiently detailed description for a WhatsApp-only admin listing.',
    'full_time', 'remote', 'published', true, true,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000008',
    'b8100000-0000-4000-8000-000000000003',
    'b8000000-0000-4000-8000-000000000001',
    'Public Email Fallback Role',
    'public-email-fallback-role',
    'A sufficiently detailed summary for a public email fallback test.',
    'A sufficiently detailed description for a public email fallback test.',
    'full_time', 'remote', 'published', true, false,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'b8200000-0000-4000-8000-000000000009',
    'b8100000-0000-4000-8000-000000000004',
    'b8000000-0000-4000-8000-000000000001',
    'Public Phone Handoff Role',
    'public-phone-handoff-role',
    'A sufficiently detailed summary for a public phone WhatsApp handoff test.',
    'A sufficiently detailed description for a public phone WhatsApp handoff test.',
    'full_time', 'remote', 'approved', false, false,
    null,
    'b8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    null, null
  );

update public.jobs
set application_contact_phone = '+90 533 999 88 77'
where id = 'b8200000-0000-4000-8000-000000000009';

insert into public.admin_job_application_recipients (
  job_id, recipient_email, recipient_whatsapp_phone,
  whatsapp_opt_in_confirmed_at, whatsapp_opt_in_confirmed_by, configured_by
) values
(
  'b8200000-0000-4000-8000-000000000001',
  'hr-admin@example.test',
  '+905331112233',
  pg_catalog.now(),
  'b8000000-0000-4000-8000-000000000001',
  'b8000000-0000-4000-8000-000000000001'
),
(
  'b8200000-0000-4000-8000-000000000007',
  null,
  '+905339998877',
  pg_catalog.now(),
  'b8000000-0000-4000-8000-000000000001',
  'b8000000-0000-4000-8000-000000000001'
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

select throws_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000002',
      'Admin listing without a configured recipient.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  '22023',
  null,
  'legacy admin-published listings without a recipient cannot accept a new application'
);
reset role;
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select public.admin_set_whatsapp_application_delivery_enabled(
  true,
  'isbulkktc_application_cv',
  'tr'
);

select ok(
  (public.admin_list_application_delivery_jobs(100) ->> 'totalCount')::integer >= 2,
  'an MFA administrator sees admin-published and legacy application delivery jobs'
);

select is(
  (
    select item.value ->> 'application_contact_email'
    from pg_catalog.jsonb_array_elements(
      public.admin_list_application_delivery_jobs(100) -> 'items'
    ) as item(value)
    where item.value ->> 'job_id' = 'b8200000-0000-4000-8000-000000000001'
  ),
  'hr-admin@example.test',
  'only the MFA-verified admin delivery queue returns the private recipient'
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
  (
    select item.value ->> 'application_contact_email'
    from pg_catalog.jsonb_array_elements(
      public.admin_list_application_delivery_jobs(100) -> 'items'
    ) as item(value)
    where item.value ->> 'job_id' = 'b8200000-0000-4000-8000-000000000002'
  ),
  'hr-legacy@example.test',
  'the MFA-gated admin RPC reads the private recipient table'
);

select is(
  (select application_contact_email
   from public.jobs
   where id = 'b8200000-0000-4000-8000-000000000002'),
  null,
  'configuring direct CV delivery never writes the recipient into the public jobs row'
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

select throws_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000006',
      'override@example.test'
    )$$,
  '42501',
  null,
  'an admin-published listing with an active employer owner cannot be diverted to direct mail'
);

select lives_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000005',
      'hr-approved@example.test'
    )$$,
  'an approved platform listing can receive an admin-selected recipient before publication'
);

select lives_ok(
  $select$select public.admin_bulk_create_jobs(
    '[{"companyId":"b8100000-0000-4000-8000-000000000001","title":"Manual Test Job Without Delivery","slug":"manual-test-job-without-delivery","summary":"A sufficiently detailed summary for this manual admin listing.","description":"A sufficiently detailed description for the manual admin listing creation test.","jobType":"full_time","workplaceMode":"on_site"}]'::jsonb
    )$select$,
  'admin can create a listing without email so a private channel can be configured before publication'
);

select lives_ok(
  $$select public.admin_bulk_create_jobs(
    '[{"companyId":"b8100000-0000-4000-8000-000000000001","title":"Manual Test Job With Delivery","slug":"manual-test-job-with-delivery","summary":"A sufficiently detailed summary for this manual admin listing.","description":"A sufficiently detailed description for the manual admin listing creation test.","jobType":"full_time","workplaceMode":"on_site","district":"Girne","applicationContactEmail":"jobs-admin@example.test"}]'::jsonb
    )$$,
  'admin bulk job creation accepts a valid recipient address'
);

select is(
  (
    select item.value ->> 'application_contact_email'
    from pg_catalog.jsonb_array_elements(
      public.admin_list_application_delivery_jobs(100) -> 'items'
    ) as item(value)
    join public.jobs job on job.id::text = item.value ->> 'job_id'
    where job.slug = 'manual-test-job-with-delivery'
  ),
  'jobs-admin@example.test',
  'admin bulk-created jobs persist the explicitly selected recipient privately'
);

select is(
  (
    select application_contact_email
    from public.jobs
    where slug = 'manual-test-job-with-delivery'
  ),
  null,
  'admin bulk creation does not expose its CV destination through jobs'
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

select throws_ok(
  $$select public.admin_update_job_application_contact(
      'b8200000-0000-4000-8000-000000000005',
      null,
      '+905551234567',
      false
    )$$,
  '22023',
  null,
  'the admin cannot register a WhatsApp number without employer opt-in'
);

select is(
  public.admin_update_job_application_contact(
    'b8200000-0000-4000-8000-000000000005',
    null,
    '+905551234567',
    true
  ) ->> 'whatsappConfigured',
  'true',
  'the admin can configure a phone-only destination after confirming employer opt-in'
);

select is(
  (
    select application_contact_email
    from public.jobs
    where id = 'b8200000-0000-4000-8000-000000000005'
  ),
  null,
  'phone-only delivery does not populate the public jobs e-mail field'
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

reset role;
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

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select set_config(
  'test.public_email_application_id',
  public.apply_to_job(
    'b8200000-0000-4000-8000-000000000008',
    'Application routed to the company public e-mail.',
    false,
    'b8300000-0000-4000-8000-000000000001',
    false
  )::text,
  true
);

reset role;

select is(
  (
    select recipient_email
    from public.direct_application_email_outbox
    where application_id = current_setting('test.public_email_application_id')::uuid
  ),
  'recruiting-public@example.test',
  'admin-managed applications use the company public e-mail when no private override exists'
);

set local role authenticated;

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
      'b8300000-0000-4000-8000-000000000001',
      true
    )$$,
  'a candidate can apply to an admin-published listing for an unverified company when a recipient is configured'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox
    where recipient_email = 'hr-admin@example.test'
  ),
  1,
  'a new application to an admin listing is routed directly to the configured employer email'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_whatsapp_outbox
    where recipient_phone = '+905331112233'
  ),
  1,
  'a dual-channel application also queues the CV through WhatsApp after candidate opt-in'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000006',
      'This admin-published listing belongs to a company with an active employer owner.',
      false,
      'b8300000-0000-4000-8000-000000000001'
    )$$,
  'admin-published listings with an active employer owner still accept applications through the normal workflow'
);

reset role;
select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000006'
  ),
  0,
  'admin-published listings with an active owner never enter the direct CV email queue'
);


select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000007',
      'Phone-only admin listing uses candidate-controlled WhatsApp.',
      false,
      'b8300000-0000-4000-8000-000000000001',
      false
    )$$,
  'a phone-only admin listing accepts the application without paid WhatsApp API consent'
);

select is(
  (
    select whatsapp_delivery_status
    from public.list_my_applications()
    where job_id = 'b8200000-0000-4000-8000-000000000007'
  ),
  'candidate_action_required',
  'phone-only application remains pending until the candidate finishes WhatsApp manually'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000007'
  ),
  0,
  'a phone-only job never enters the e-mail outbox'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_whatsapp_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000007'
  ),
  0,
  'candidate-controlled WhatsApp never enters the paid Meta outbox'
);


select ok(
  exists (
    select 1
    from public.notifications notification
    join public.application_events event on event.id = notification.application_event_id
    join public.applications application on application.id = event.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000006'
      and notification.user_id = 'b8000000-0000-4000-8000-000000000004'
  ),
  'the linked employer owner receives the normal in-app application notification'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select ok(
  not has_table_privilege('authenticated', 'public.admin_job_application_recipients', 'SELECT'),
  'authenticated users cannot read private admin CV recipient records'
);

select ok(
  not has_table_privilege('anon', 'public.admin_job_application_recipients', 'SELECT'),
  'anonymous users cannot read private admin CV recipient records'
);

select throws_ok(
  $$select recipient_whatsapp_phone from public.admin_job_application_recipients$$,
  '42501',
  null,
  'authenticated users cannot read private employer WhatsApp numbers'
);

select throws_ok(
  $$select recipient_email from public.admin_job_application_recipients$$,
  '42501',
  null,
  'authenticated users cannot query private admin CV recipient records directly'
);

select ok(
  not has_table_privilege('authenticated', 'public.direct_application_whatsapp_outbox', 'SELECT'),
  'authenticated users cannot read private WhatsApp delivery records'
);

select throws_ok(
  $$select count(*) from public.direct_application_whatsapp_outbox$$,
  '42501',
  null,
  'authenticated users cannot query private WhatsApp delivery records'
);

select ok(
  not has_table_privilege('authenticated', 'public.direct_application_email_outbox', 'SELECT'),
  'authenticated users cannot read direct employer CV delivery records'
);

select throws_ok(
  $$select count(*) from public.direct_application_email_outbox$$,
  '42501',
  null,
  'authenticated users cannot query private direct employer CV delivery records'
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
  3,
  'the service worker claims private overrides and public company-email fallback messages'
);

select is(
  (select count(*)::integer from public.claim_direct_application_whatsapp_outbox(20)),
  1,
  'the service worker claims only the separately opted-in legacy provider message'
);

select set_config(
  'test.direct_whatsapp_outbox_id',
  (
    select outbox.id::text
    from public.direct_application_whatsapp_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000001'
    limit 1
  ),
  true
);

select set_config(
  'test.direct_whatsapp_application_id',
  (
    select outbox.application_id::text
    from public.direct_application_whatsapp_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000001'
    limit 1
  ),
  true
);

select is(
  public.record_application_whatsapp_delivery_event(
    null,
    'sent',
    current_setting('test.direct_whatsapp_outbox_id')::uuid
  ),
  1,
  'Meta can reconcile a sent callback by the durable outbox reference when the send response was lost'
);

select public.finish_direct_application_whatsapp(
  current_setting('test.direct_whatsapp_outbox_id')::uuid,
  'wamid.admin-delivery-0001',
  null
);

select is(
  (
    select delivery_status
    from public.direct_application_whatsapp_outbox
    where id = current_setting('test.direct_whatsapp_outbox_id')::uuid
  ),
  'sent',
  'a late API response cannot regress a webhook-confirmed sent status'
);

select is(
  public.record_application_whatsapp_delivery_event('wamid.admin-delivery-0001', 'delivered'),
  1,
  'the Meta delivered webhook updates WhatsApp delivery status'
);

select is(
  public.record_application_whatsapp_delivery_event('wamid.admin-delivery-0001', 'read'),
  1,
  'the Meta read webhook updates WhatsApp delivery status'
);

select is(
  public.record_application_whatsapp_delivery_event('wamid.admin-delivery-0001', 'sent'),
  1,
  'an out-of-order sent event is handled safely'
);

select is(
  (
    select delivery_status
    from public.direct_application_whatsapp_outbox
    where id = current_setting('test.direct_whatsapp_outbox_id')::uuid
  ),
  'read',
  'a read WhatsApp status never regresses to sent'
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
    select whatsapp_delivery_status
    from public.list_my_applications()
    where application_id = current_setting('test.direct_whatsapp_application_id')::uuid
  ),
  'read',
  'the candidate dashboard reports WhatsApp read separately from email delivered'
);

select is(
  (
    public.get_public_job_details('manual-admin-delivery-role')
      ->> 'application_contact_email'
  ),
  null,
  'the candidate-facing job detail never exposes the admin-only recipient address'
);

select is(
  public.get_public_job_details('manual-admin-delivery-role')->>'whatsapp_application_available',
  'true',
  'public job detail exposes WhatsApp availability as a boolean'
);

select is(
  public.get_public_job_details('manual-admin-delivery-role')->>'application_whatsapp_phone',
  null,
  'public job detail never exposes the private employer WhatsApp number'
);

select is(
  (
    select item.value ->> 'application_contact_email'
    from pg_catalog.jsonb_array_elements(
      public.search_public_jobs('', null, null, null, 1) -> 'jobs'
    ) as item(value)
    where item.value ->> 'slug' = 'manual-admin-delivery-role'
  ),
  null,
  'the candidate-facing job search never exposes the admin-only recipient address'
);

select is(
  (
    select item.value ->> 'whatsapp_application_available'
    from pg_catalog.jsonb_array_elements(
      public.search_public_jobs('', null, null, null, 1) -> 'jobs'
    ) as item(value)
    where item.value ->> 'slug' = 'manual-admin-delivery-role'
  ),
  'true',
  'public job search exposes WhatsApp availability as a boolean only'
);

select is(
  (
    select item.value ->> 'application_whatsapp_phone'
    from pg_catalog.jsonb_array_elements(
      public.search_public_jobs('', null, null, null, 1) -> 'jobs'
    ) as item(value)
    where item.value ->> 'slug' = 'manual-admin-delivery-role'
  ),
  null,
  'public job search never returns the private WhatsApp number'
);

reset role;

-- Regression: the private recipient table is not the only source of delivery
-- information. Admin listings may use their published company e-mail and
-- recruitment phone even when the Meta Business API is disabled.
update public.companies
set public_email = 'recruitment@example.test'
where id = 'b8100000-0000-4000-8000-000000000001';

update public.jobs
set application_contact_phone = '+905331234567'
where id = 'b8200000-0000-4000-8000-000000000002';

delete from public.admin_job_application_recipients
where job_id = 'b8200000-0000-4000-8000-000000000002';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select public.admin_set_whatsapp_application_delivery_enabled(false, null, null);

select lives_ok(
  $$select public.admin_publish_approved_job('b8200000-0000-4000-8000-000000000009')$$,
  'an MFA admin can publish a phone-only listing with its public phone while the paid WhatsApp provider is disabled'
);

reset role;

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select is(
  public.get_public_job_details('legacy-admin-application-delivery-role')->>'email_application_available',
  'true',
  'admin listing exposes e-mail availability from the company contact e-mail'
);

select is(
  public.get_public_job_details('legacy-admin-application-delivery-role')->>'whatsapp_application_available',
  'true',
  'admin listing exposes candidate-initiated WhatsApp handoff from the listing phone even when Meta is disabled'
);

select lives_ok(
  $$select public.apply_to_job(
      'b8200000-0000-4000-8000-000000000002',
      'I agree to send my CV to the listed company contact channels.',
      false,
      'b8300000-0000-4000-8000-000000000002',
      false
    )$$,
  'candidate can apply through company e-mail while paid WhatsApp is disabled'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000002'
      and application.candidate_id = 'b8000000-0000-4000-8000-000000000003'
      and outbox.recipient_email = 'recruitment@example.test'
  ),
  1,
  'company public e-mail receives the direct CV e-mail outbox item'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_whatsapp_outbox outbox
    join public.applications application on application.id = outbox.application_id
    where application.job_id = 'b8200000-0000-4000-8000-000000000002'
      and application.candidate_id = 'b8000000-0000-4000-8000-000000000003'
  ),
  0,
  'candidate-initiated handoff does not fake a Meta API message or provider delivery'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select is(
  (
    select whatsapp_delivery_status
    from public.list_my_applications()
    where job_id = 'b8200000-0000-4000-8000-000000000002'
  ),
  'not_requested',
  'the e-mail destination takes precedence over a redundant manual WhatsApp handoff'
);

reset role;

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"b8000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';

select set_config(
  'test.public_phone_application_id',
  public.apply_to_job(
    'b8200000-0000-4000-8000-000000000009',
    'Application routed to candidate-side WhatsApp handoff.',
    false,
    'b8300000-0000-4000-8000-000000000002',
    false
  )::text,
  true
);

select is(
  (
    select whatsapp_delivery_status
    from public.list_my_applications()
    where application_id = current_setting('test.public_phone_application_id')::uuid
  ),
  'candidate_action_required',
  'phone-only applications remain pending until the candidate completes WhatsApp manually'
);

select is(
  (
    select phone
    from public.list_my_application_whatsapp_handoffs()
    where application_id = current_setting('test.public_phone_application_id')::uuid
  ),
  '+90 533 999 88 77',
  'the candidate handoff RPC returns only the public listing phone for the application owner'
);

-- Outbox relations must remain unreadable to candidates. Inspect queue side
-- effects only after returning to the privileged test role.
reset role;

select is(
  (
    select count(*)::integer
    from public.direct_application_email_outbox
    where application_id = current_setting('test.public_phone_application_id')::uuid
  ),
  0,
  'phone-only manual handoff does not enqueue a paid e-mail delivery'
);

select is(
  (
    select count(*)::integer
    from public.direct_application_whatsapp_outbox
    where application_id = current_setting('test.public_phone_application_id')::uuid
  ),
  0,
  'normal WhatsApp handoff never creates a paid WhatsApp Business API outbox message'
);

reset role;
select ok(
  public.is_public_whatsapp_handoff_phone_valid('+90 533 999 88 77'),
  'valid E.164-style public phone numbers with formatting are accepted'
);

select ok(
  public.is_public_whatsapp_handoff_phone_valid('0533 999 88 77'),
  'local 11-digit mobile numbers normalize to a KKTC country-code phone'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('12345678'),
  'short local strings cannot be advertised as a working WhatsApp handoff'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('call the employer'),
  'non-numeric public phone contact text is rejected'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('00000000000'),
  'invalid zero-only phone numbers are rejected'
);

select ok(
  public.is_public_whatsapp_handoff_phone_valid('0044 20 7946 0958'),
  '00-prefixed international phone numbers pass the public handoff validator'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('0090 000 00 00 00'),
  'international phone numbers with an all-zero subscriber part are rejected'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('0044 0000000000'),
  '00-prefixed international numbers with a zero-only subscriber are rejected for multi-digit country codes'
);

select ok(
  not public.is_public_whatsapp_handoff_phone_valid('+44 0000000000'),
  'plus-prefixed international numbers with a zero-only subscriber are rejected for multi-digit country codes'
);

select * from finish();
rollback;
