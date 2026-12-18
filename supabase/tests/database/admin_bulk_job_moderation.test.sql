begin;

select plan(19);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('97000000-0000-4000-8000-000000000001', 'bulk-aal1@example.test', '{"display_name":"Bulk AAL1"}'),
  ('97000000-0000-4000-8000-000000000002', 'bulk-aal2@example.test', '{"display_name":"Bulk AAL2"}'),
  ('97000000-0000-4000-8000-000000000003', 'bulk-member@example.test', '{"display_name":"Bulk Member"}'),
  ('97000000-0000-4000-8000-000000000004', 'bulk-candidate@example.test', '{"display_name":"Bulk Candidate"}');

insert into public.user_roles (user_id, role)
values
  ('97000000-0000-4000-8000-000000000001', 'platform_admin'),
  ('97000000-0000-4000-8000-000000000002', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values
  ('97000000-0000-4000-8000-000000000201',
   'Bulk Moderation Pending Company', 'bulk-moderation-pending-company', 'pending');

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, status, publication_source
)
values
  ('97000000-0000-4000-8000-000000000101',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk AAL1 Guard', 'bulk-aal1-guard',
   'A sufficiently long summary for the AAL1 bulk review authorization test.',
   'A sufficiently long description for the AAL1 bulk moderation authorization regression test.',
   'full_time', 'on_site', 'pending_review', 'platform'),
  ('97000000-0000-4000-8000-000000000102',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk Approval One', 'bulk-approval-one',
   'A sufficiently long summary for the first bulk approval test listing.',
   'A sufficiently long description for the first bulk approval regression test listing.',
   'full_time', 'on_site', 'pending_review', 'platform'),
  ('97000000-0000-4000-8000-000000000103',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk Approval Two', 'bulk-approval-two',
   'A sufficiently long summary for the second bulk approval test listing.',
   'A sufficiently long description for the second bulk approval regression test listing.',
   'part_time', 'hybrid', 'pending_review', 'platform'),
  ('97000000-0000-4000-8000-000000000104',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk Rejection Test', 'bulk-rejection-test',
   'A sufficiently long summary for the bulk rejection test listing.',
   'A sufficiently long description for the bulk rejection regression test listing.',
   'full_time', 'remote', 'pending_review', 'platform'),
  ('97000000-0000-4000-8000-000000000105',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk Safe Delete Test', 'bulk-safe-delete-test',
   'A sufficiently long summary for the safe bulk deletion test listing.',
   'A sufficiently long description for the safe bulk deletion regression test listing.',
   'full_time', 'on_site', 'pending_review', 'platform'),
  ('97000000-0000-4000-8000-000000000106',
   '97000000-0000-4000-8000-000000000201',
   '97000000-0000-4000-8000-000000000002',
   'Bulk Applied Listing', 'bulk-applied-listing',
   'A sufficiently long summary for the listing with an existing application.',
   'A sufficiently long description for the listing with application history.',
   'full_time', 'on_site', 'pending_review', 'platform');

insert into public.applications (job_id, candidate_id, cover_letter)
values (
  '97000000-0000-4000-8000-000000000106',
  '97000000-0000-4000-8000-000000000004',
  'Candidate application history must be preserved.'
);

select ok(
  not has_function_privilege('anon', 'public.admin_bulk_review_jobs(uuid[],text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_bulk_delete_pending_jobs(uuid[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_bulk_create_jobs(jsonb)', 'EXECUTE'),
  'anonymous clients cannot execute any bulk moderation RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.admin_bulk_review_jobs(uuid[],text,text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.admin_bulk_delete_pending_jobs(uuid[])', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.admin_bulk_create_jobs(jsonb)', 'EXECUTE'),
  'the authenticated role can call the RPCs, whose internal guards enforce administrator authority'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_bulk_review_jobs(
    array['97000000-0000-4000-8000-000000000102']::uuid[], 'approved', null
  )$$,
  '42501', null,
  'an AAL1 platform administrator cannot run bulk moderation'
);
reset role;
select is(
  (select status from public.jobs where id = '97000000-0000-4000-8000-000000000102'),
  'pending_review',
  'the AAL1 attempt changes no listing'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';
select throws_ok(
  $$select public.admin_bulk_review_jobs(
    array['97000000-0000-4000-8000-000000000102']::uuid[], 'approved', null
  )$$,
  '42501', null,
  'AAL2 without platform-admin role cannot run bulk moderation'
);
reset role;

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.admin_bulk_review_jobs(
    array['97000000-0000-4000-8000-000000000104']::uuid[], 'rejected', null
  )$$,
  '22023', null,
  'bulk rejection requires a reason'
);
select is(
  (select status from public.jobs where id = '97000000-0000-4000-8000-000000000104'),
  'pending_review',
  'invalid rejection note leaves every selected listing unchanged'
);

select is(
  public.admin_bulk_review_jobs(
    array[
      '97000000-0000-4000-8000-000000000102',
      '97000000-0000-4000-8000-000000000103'
    ]::uuid[],
    'approved',
    'Bulk review completed.'
  ),
  2,
  'AAL2 platform admin can approve multiple listings in one transaction'
);
reset role;
select is(
  (select count(*)::integer from public.jobs
   where id in (
     '97000000-0000-4000-8000-000000000102',
     '97000000-0000-4000-8000-000000000103'
   ) and status = 'approved' and reviewed_by = '97000000-0000-4000-8000-000000000002'),
  2,
  'both listings persist their approved state and review attribution'
);
select is(
  (select count(*)::integer from public.audit_logs
   where resource_type = 'job'
     and resource_id in (
       '97000000-0000-4000-8000-000000000102',
       '97000000-0000-4000-8000-000000000103'
     )
     and action = 'job.moderated'),
  2,
  'each bulk approval writes a redacted audit record'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';
select is(
  public.admin_bulk_review_jobs(
    array['97000000-0000-4000-8000-000000000104']::uuid[],
    'rejected',
    'Please update the salary and work schedule.'
  ),
  1,
  'AAL2 platform admin can reject a listing with a reason'
);
reset role;
select is(
  (select status || ':' || moderation_note
   from public.jobs where id = '97000000-0000-4000-8000-000000000104'),
  'rejected:Please update the salary and work schedule.',
  'rejection reason and state are persisted together'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';
select throws_ok(
  $$select public.admin_bulk_delete_pending_jobs(
    array['97000000-0000-4000-8000-000000000106']::uuid[]
  )$$,
  '22023', null,
  'a pending listing with candidate applications cannot be deleted'
);
select is(
  public.admin_bulk_delete_pending_jobs(
    array['97000000-0000-4000-8000-000000000105']::uuid[]
  ),
  1,
  'a pending platform listing without applications can be safely deleted'
);
reset role;
select ok(
  exists (select 1 from public.jobs where id = '97000000-0000-4000-8000-000000000106')
  and not exists (select 1 from public.jobs where id = '97000000-0000-4000-8000-000000000105'),
  'safe deletion removes only the clean listing and preserves the applied-to listing'
);
select is(
  (select count(*)::integer from public.audit_logs
   where resource_type = 'job'
     and resource_id = '97000000-0000-4000-8000-000000000105'
     and action = 'job.deleted'),
  1,
  'successful deletion is audited'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"97000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';
select is(
  public.admin_bulk_create_jobs(
    '[{
      "companyId":"97000000-0000-4000-8000-000000000201",
      "title":"Manual Platform Listing",
      "slug":"manual-platform-listing",
      "summary":"A sufficiently long summary for the manual platform listing test.",
      "description":"A sufficiently long description for the administrator-created platform listing and review queue test.",
      "requirements":"Relevant work experience.",
      "responsibilities":"Support the local team.",
      "jobType":"full_time",
      "applicationContactEmail":"jobs@example.test",
      "workplaceMode":"hybrid",
      "district":"Girne"
    }]'::jsonb
  ),
  1,
  'administrator can manually create a platform listing for an unverified company'
);
reset role;
select ok(
  exists (
    select 1 from public.jobs
    where slug = 'manual-platform-listing'
      and company_id = '97000000-0000-4000-8000-000000000201'
      and created_by = '97000000-0000-4000-8000-000000000002'
      and status = 'pending_review'
      and publication_source = 'platform'
      and reviewed_by is null
      and reviewed_at is null
  ),
  'manual admin listing is saved in the review queue and is not automatically published or approved'
);
select is(
  (select count(*)::integer from public.audit_logs
   where action = 'job.admin_created'
     and resource_type = 'job'
     and metadata_redacted ->> 'publication_source' = 'platform'),
  1,
  'manual listing creation is recorded in the audit log'
);

reset role;
select * from finish();
rollback;
