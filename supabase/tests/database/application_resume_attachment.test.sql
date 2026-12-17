begin;

select plan(10);

insert into auth.users (
  id, email, email_confirmed_at, raw_user_meta_data
) values
  (
    'a8000000-0000-4000-8000-000000000001',
    'resume-candidate-attachment@example.test',
    pg_catalog.now(),
    '{"display_name":"Resume Candidate"}'
  ),
  (
    'a8000000-0000-4000-8000-000000000003',
    'other-candidate-attachment@example.test',
    pg_catalog.now(),
    '{"display_name":"Other Candidate"}'
  );

update public.profiles
set account_audience = 'candidate'
where id in (
  'a8000000-0000-4000-8000-000000000001',
  'a8000000-0000-4000-8000-000000000003'
);

insert into public.candidate_profiles (user_id)
values
  ('a8000000-0000-4000-8000-000000000001'),
  ('a8000000-0000-4000-8000-000000000003');

insert into public.companies (id, name, slug, verification_status)
values (
  'a8100000-0000-4000-8000-000000000001',
  'Resume Attachment Company',
  'resume-attachment-suite-company',
  'verified'
);

insert into public.jobs (id, company_id, created_by, title, slug, summary, description, job_type, workplace_mode, status, reviewed_by, reviewed_at, published_at, expires_at)
values
  (
    'a8200000-0000-4000-8000-000000000001', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'Parsed Resume Role', 'parsed-resume-attachment-role',
    'A sufficiently detailed summary for the parsed resume test role.',
    'A sufficiently detailed description for the parsed resume test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'a8200000-0000-4000-8000-000000000002', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'Uploaded Resume Role', 'uploaded-resume-attachment-role',
    'A sufficiently detailed summary for the uploaded resume test role.',
    'A sufficiently detailed description for the uploaded resume test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'a8200000-0000-4000-8000-000000000003', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'Other Candidate Resume Role', 'other-candidate-attachment-role',
    'A sufficiently detailed summary for the other candidate resume test role.',
    'A sufficiently detailed description for the other candidate resume test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'a8200000-0000-4000-8000-000000000004', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'No Resume Role', 'no-resume-attachment-role',
    'A sufficiently detailed summary for the no resume test role.',
    'A sufficiently detailed description for the no resume test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'a8200000-0000-4000-8000-000000000005', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'Duplicate Role', 'duplicate-attachment-role',
    'A sufficiently detailed summary for the duplicate test role.',
    'A sufficiently detailed description for the duplicate test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  ),
  (
    'a8200000-0000-4000-8000-000000000006', 'a8100000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001', 'Processing Resume Role', 'processing-resume-attachment-role',
    'A sufficiently detailed summary for the processing resume test role.',
    'A sufficiently detailed description for the processing resume test role.',
    'full_time', 'remote', 'published',
    'a8000000-0000-4000-8000-000000000001', pg_catalog.now(),
    pg_catalog.now() - interval '1 day', pg_catalog.now() + interval '30 days'
  );

insert into public.resumes (id, candidate_id, storage_path, original_filename, file_size_bytes, mime_type, status)
values
  (
    'a9000000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001/parsed.pdf', 'parsed.pdf', 1024, 'application/pdf', 'parsed'
  ),
  (
    'a9000000-0000-4000-8000-000000000002', 'a8000000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001/uploaded.pdf', 'uploaded.pdf', 1024, 'application/pdf', 'uploaded'
  ),
  (
    'a9000000-0000-4000-8000-000000000003', 'a8000000-0000-4000-8000-000000000003',
    'a8000000-0000-4000-8000-000000000003/parsed.pdf', 'parsed.pdf', 1024, 'application/pdf', 'parsed'
  ),
  (
    'a9000000-0000-4000-8000-000000000004', 'a8000000-0000-4000-8000-000000000001',
    'a8000000-0000-4000-8000-000000000001/processing.pdf', 'processing.pdf', 1024, 'application/pdf', 'processing'
  );

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(
  $$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000001',
      'I would like to apply with my CV.',
      true,
      'a9000000-0000-4000-8000-000000000001'
    )$$,
  'apply_to_job accepts an owned, parsed resume_id'
);

select is(
  (select resume_id from public.applications where job_id = 'a8200000-0000-4000-8000-000000000001'),
  'a9000000-0000-4000-8000-000000000001',
  'the attached resume is stored on the application row'
);

select lives_ok(
  $$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000002',
      'An uploaded resume is ready to attach.',
      false,
      'a9000000-0000-4000-8000-000000000002'
    )$$,
  'apply_to_job accepts an owned, uploaded resume without requiring profile parsing'
);

select is(
  (select resume_id from public.applications where job_id = 'a8200000-0000-4000-8000-000000000002'),
  'a9000000-0000-4000-8000-000000000002',
  'the uploaded resume is stored on the application row'
);

select throws_ok(
  $$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000006',
      'A resume still being processed is not available.',
      false,
      'a9000000-0000-4000-8000-000000000004'
    )$$,
  '22023',
  null,
  'apply_to_job rejects a resume still being processed'
);

select throws_ok(
  $$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000003',
      'This resume belongs to someone else.',
      false,
      'a9000000-0000-4000-8000-000000000003'
    )$$,
  '22023',
  null,
  'apply_to_job rejects a resume owned by another candidate'
);

select throws_ok(
  $cv$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000004',
      'No CV attached.',
      false,
      null
    )$cv$,
  '22023',
  null,
  'apply_to_job requires a CV for every submitted application'
);

select lives_ok(
  $cv$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000005',
      'First application to this role.',
      false,
      'a9000000-0000-4000-8000-000000000001'
    )$cv$,
  'the first application with an attached CV is accepted'
);

select throws_ok(
  $cv$select public.apply_to_job(
      'a8200000-0000-4000-8000-000000000005',
      'A second application to the same role.',
      false,
      'a9000000-0000-4000-8000-000000000001'
    )$cv$,
  '23505',
  null,
  'a duplicate application to the same role is rejected'
);

reset role;
select throws_ok(
  $cv$delete from public.resumes
    where id = 'a9000000-0000-4000-8000-000000000001'$cv$,
  '23503',
  null,
  'a CV attached to a submitted application cannot be deleted'
);

rollback;