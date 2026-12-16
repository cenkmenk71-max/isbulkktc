begin;

-- The local stack seeds real source listings (supabase/seed-source-jobs.sql)
-- before this suite runs. The assertions below define their own fixtures, so
-- remove any committed source data first; the transaction rolls back, leaving
-- the seed intact for the E2E run that follows.
delete from public.job_source_imports;
delete from public.jobs where publication_source = 'source_site';
delete from public.companies where slug like 'source-%';

-- İşBul 6 yeni platform şirketi ve ilanı izolasyonu (20261128150000 seed).
delete from public.jobs where company_id in (
  select id from public.companies where slug in (
    'girne-otel-turizm-isletmesi',
    'lefkosa-perakende-magazacilik',
    'serena-group',
    'kktc-restoran-kafe-isletmesi',
    'gozel-beauty',
    'benli-supermarket',
    'oral-companies',
    'nazif-misel-nail-studio'
  )
);
delete from public.companies where slug in (
  'girne-otel-turizm-isletmesi',
  'lefkosa-perakende-magazacilik',
  'serena-group',
  'kktc-restoran-kafe-isletmesi',
  'gozel-beauty',
  'benli-supermarket',
  'oral-companies',
  'nazif-misel-nail-studio'
);

select plan(56);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('91000000-0000-4000-8000-000000000001', 'integrity-owner@example.test',
   '{"display_name":"Integrity Owner"}'),
  ('91000000-0000-4000-8000-000000000002', 'integrity-suspended@example.test',
   '{"display_name":"Integrity Suspended"}'),
  ('91000000-0000-4000-8000-000000000003', 'integrity-employer-only@example.test',
   '{"display_name":"Integrity Employer Only"}'),
  ('91000000-0000-4000-8000-000000000004', 'integrity-platform-admin@example.test',
   '{"display_name":"Integrity Platform Admin"}'),
  ('91000000-0000-4000-8000-000000000005', 'integrity-employer-candidate@example.test',
   '{"display_name":"Integrity Employer Candidate"}'),
  ('91000000-0000-4000-8000-000000000006', 'integrity-candidate-with-company@example.test',
   '{"display_name":"Integrity Candidate With Company"}'),
  ('91000000-0000-4000-8000-000000000007', 'integrity-forged-account-mode@example.test',
   '{"display_name":"Integrity Forged Mode","account_audience":"candidate"}');

select is(
  (select account_audience from public.profiles
   where id = '91000000-0000-4000-8000-000000000007'),
  null,
  'client-controlled auth metadata cannot assign candidate contact visibility'
);

insert into public.user_roles (user_id, role)
values ('91000000-0000-4000-8000-000000000004', 'platform_admin');

-- User 1 is a candidate-only member. User 3 deliberately has both a
-- candidate profile and an active employer membership: employer role wins.
insert into public.candidate_profiles (user_id)
values
  ('91000000-0000-4000-8000-000000000001'),
  ('91000000-0000-4000-8000-000000000003'),
  ('91000000-0000-4000-8000-000000000005'),
  ('91000000-0000-4000-8000-000000000006');

update public.profiles
set account_audience = 'candidate'
where id = '91000000-0000-4000-8000-000000000001';

update public.profiles
set account_audience = 'employer'
where id in (
  '91000000-0000-4000-8000-000000000002',
  '91000000-0000-4000-8000-000000000003',
  '91000000-0000-4000-8000-000000000004',
  '91000000-0000-4000-8000-000000000005'
);

update public.profiles
set account_audience = 'candidate'
where id = '91000000-0000-4000-8000-000000000006';

update public.profiles
set status = 'suspended'
where id = '91000000-0000-4000-8000-000000000002';

insert into public.companies (
  id, name, slug, verification_status, profile_description, categories, website,
  phone, public_email, address, municipality
)
values
  ('92000000-0000-4000-8000-000000000001', 'Integrity Platform Co',
   'integrity-platform-co', 'verified',
   'A public platform employer profile. Contact: 0533 123 45 67; integrity-profile@example.test; Address: 42 Test Caddesi.',
   array['Retail']::text[], 'https://platform.example.test',
   '0533 123 45 67', 'integrity@company.test', '42 Test Caddesi', 'Lefkoşa'),
  ('92000000-0000-4000-8000-000000000002', 'Integrity Source Co',
   'source-integrity-source-co', 'pending',
   'A public imported employer profile. Phone: 0533 987 65 43; source-profile@example.test; Full address: 27 Import Sokak.',
   array['Hospitality']::text[], 'https://source.example.test',
   '0533 987 65 43', 'source@company.test', '27 Import Sokak', 'Girne');

insert into public.company_members (company_id, user_id, membership_role)
values
  -- This account is suspended at profiles.status but its membership row is
  -- intentionally left active to exercise the legacy policy bypass.
  ('92000000-0000-4000-8000-000000000001',
   '91000000-0000-4000-8000-000000000002', 'recruiter'),
  -- User 3 has a dual candidate profile, but is an active employer member.
  ('92000000-0000-4000-8000-000000000002',
   '91000000-0000-4000-8000-000000000003', 'owner'),
  -- User 6 is explicitly in candidate mode despite retaining employer access
  -- to a different company workspace.
  ('92000000-0000-4000-8000-000000000002',
   '91000000-0000-4000-8000-000000000006', 'recruiter');

insert into public.company_directory_overrides (
  directory_entry_id, directory_location_index, company_name,
  profile_description, categories, phone, public_email, address, municipality
)
values (
  'ChIJIntegrityCompanyEntry001', 0, 'Integrity Platform Co',
  'An approved member company directory override. Phone: 0533 123 45 67; override-profile@example.test; Address: 42 Test Caddesi.',
  '{}'::text[], '0533 123 45 67', 'integrity@company.test',
  '42 Test Caddesi', 'Lefkoşa'
);

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  requirements, responsibilities, job_type, workplace_mode, district, status,
  reviewed_by, reviewed_at, published_at, expires_at, publication_source
)
values
  (
    '93000000-0000-4000-8000-000000000001',
    '92000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001',
    'Integrity Platform Role', 'integrity-platform-role',
    'A platform listing used to anchor the public visibility assertions. 0533 123 45 67; integrity-summary@example.test; Açık adres: 42 Test Caddesi, Lefkoşa.',
    'A platform listing used to anchor the public visibility assertions in this suite. Daily inventory and customer support duties. WhatsApp CV Başvuru: +90 548 850 53 09. E-posta: integrity-job@example.test. Açık adres: 42 Test Caddesi, Lefkoşa.',
    'Active members can read this requirement. Telefon: 0533 123 45 67; integrity-requirements@example.test; Adres: 42 Test Caddesi.',
    'Active members can read these responsibilities. 0533 123 45 67; integrity-work@example.test; Full address: 42 Test Caddesi.',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    '91000000-0000-4000-8000-000000000001', now(),
    now() - interval '1 day', now() + interval '30 days', 'platform'
  ),
  (
    '93000000-0000-4000-8000-000000000002',
    '92000000-0000-4000-8000-000000000002',
    null,
    'Integrity Mapped Source Role', 'integrity-mapped-source-role',
    'A source listing with valid provenance remains public. 0533 987 65 43; +357 99 123456; source-summary@example.test; E-posta: labelled-source@example.test; Address: 27 Import Sokak.',
    'A source listing with valid provenance. Duties remain visible. WhatsApp: 0533 987 65 43. E-mail: source-job@example.test. Address: 27 Import Sokak, Girne.',
    'Source requirements remain visible. Tel: 0533 987 65 43; source-requirements@example.test; Address: 27 Import Sokak.',
    'Source responsibilities remain visible. 0533 987 65 43; source-responsibilities@example.test; Full address: 27 Import Sokak.',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    null, null,
    now() - interval '1 day', now() + interval '30 days', 'source_site'
  ),
  (
    '93000000-0000-4000-8000-000000000003',
    '92000000-0000-4000-8000-000000000002',
    null,
    'Integrity Unmapped Source Role', 'integrity-unmapped-source-role',
    'A published source listing that has no provenance row at all.',
    'A published source listing that has no provenance row at all in this suite.',
    '', '',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    null, null,
    now() - interval '1 day', now() + interval '30 days', 'source_site'
  ),
  (
    '93000000-0000-4000-8000-000000000004',
    '92000000-0000-4000-8000-000000000002',
    null,
    'Integrity Stale Source Role', 'integrity-stale-source-role',
    'A source listing whose provenance window already closed upstream.',
    'A source listing whose provenance window already closed upstream in this suite.',
    '', '',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    null, null,
    now() - interval '30 days', now() + interval '30 days', 'source_site'
  );

update public.jobs
set work_location_address = '42 Test Caddesi',
    application_contact_name = 'Integrity Hiring',
    application_contact_phone = '0533 123 45 67',
    application_contact_email = 'integrity-apply@example.test',
    application_url = 'https://apply.example.test/jobs/123',
    application_instructions = 'Send CV to 0533 123 45 67 or integrity-apply@example.test.'
where slug = 'integrity-platform-role';

insert into public.job_source_imports (
  job_id, source, source_job_id, source_published_at, source_expires_at
)
values
  (
    '93000000-0000-4000-8000-000000000002', 'isbulkibris',
    '30000000-0000-4000-8000-000000000901',
    now() - interval '1 day', now() + interval '30 days'
  ),
  (
    '93000000-0000-4000-8000-000000000004', 'iskibris', '901',
    now() - interval '30 days', now() - interval '1 day'
  );

set local role anon;

select is(
  (public.search_public_jobs('Integrity Mapped Source Role', null, null, null, 1)->>'total')::integer,
  1,
  'a source listing with valid provenance is publicly visible'
);

select is(
  (public.search_public_jobs('Integrity Unmapped Source Role', null, null, null, 1)->>'total')::integer,
  0,
  'a published source listing without a provenance row is never publicly visible'
);

select is(
  public.get_public_job_details('integrity-unmapped-source-role'),
  null::jsonb,
  'the public detail RPC hides an unattributed source listing'
);

select is(
  (public.search_public_jobs('Integrity Stale Source Role', null, null, null, 1)->>'total')::integer,
  0,
  'a source listing whose provenance window closed upstream is hidden even when the platform window is open'
);

select is(
  public.get_public_job_details('integrity-stale-source-role'),
  null::jsonb,
  'the public detail RPC honours the upstream provenance window, not just the platform expiry'
);

select ok(
  public.get_public_job_details('integrity-platform-role')->>'title' = 'Integrity Platform Role'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'name' = 'Integrity Platform Co'
  and public.get_public_job_details('integrity-platform-role')->>'district' = 'Lefkoşa'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description'
    like '%A public platform employer profile.%'
  and position('0533 123 45 67' in
    coalesce((public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description', '')) = 0
  and position('integrity-profile@example.test' in
    coalesce((public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description', '')) = 0
  and position('42 Test Caddesi' in
    coalesce((public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description', '')) = 0
  and ((public.get_public_job_details('integrity-platform-role')->'company')->'categories') ? 'Retail'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'website'
    = 'https://platform.example.test'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'logo_url' is null
  and (
    select profile_description like '%A public platform employer profile.%'
      and position('0533 123 45 67' in profile_description) = 0
      and position('integrity-profile@example.test' in profile_description) = 0
      and position('42 Test Caddesi' in profile_description) = 0
    from public.get_public_directory_companies()
    where slug = 'integrity-platform-co'
  )
  and (
    select profile_description like '%An approved member company directory override.%'
      and position('0533 123 45 67' in profile_description) = 0
      and position('override-profile@example.test' in profile_description) = 0
      and position('42 Test Caddesi' in profile_description) = 0
    from public.get_public_directory_overrides()
    where directory_entry_id = 'ChIJIntegrityCompanyEntry001'
  ),
  'anonymous visitors see only job details and receive redacted public company-directory descriptions'
);

select ok(
  position('Daily inventory and customer support duties.' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) > 0
  and position('+90 548 850 53 09' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) = 0
  and position('integrity-job@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) = 0
  and position('42 Test Caddesi' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) = 0
  and position('Duties remain visible.' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'description', '')) > 0
  and position('0533 987 65 43' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'description', '')) = 0
  and position('source-job@example.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'description', '')) = 0
  and position('27 Import Sokak' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'description', '')) = 0
  and position('üyeler için gizlidir' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'description', '')) = 0,
  'anonymous platform and imported job descriptions remove contacts without visible placeholders'
);

select ok(
  position('A platform listing used to anchor the public visibility assertions.' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'summary', '')) > 0
  and position('0533 123 45 67' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'summary', '')) = 0
  and position('integrity-summary@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'summary', '')) = 0
  and position('42 Test Caddesi' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'summary', '')) = 0
  and position('A source listing with valid provenance remains public.' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) > 0
  and position('source-summary@example.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0
  and position('+357 99 123456' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0
  and position('labelled-source@example.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0
  and position('.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0
  and position('27 Import Sokak' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0
  and position('üyeler için gizlidir' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'summary', '')) = 0,
  'anonymous visitors see job summaries after contact removal without visible placeholders'
);

select ok(
  position('Active members can read this requirement.' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'requirements', '')) > 0
  and position('Active members can read these responsibilities.' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'responsibilities', '')) > 0
  and position('Source requirements remain visible.' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'requirements', '')) > 0
  and position('Source responsibilities remain visible.' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'responsibilities', '')) > 0
  and position('0533 123 45 67' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'requirements', '')) = 0
  and position('integrity-requirements@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'requirements', '')) = 0
  and position('integrity-work@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'responsibilities', '')) = 0
  and position('0533 987 65 43' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'requirements', '')) = 0
  and position('source-responsibilities@example.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'responsibilities', '')) = 0,
  'anonymous visitors see job requirements and responsibilities for all sources after contact redaction'
);

select ok(
  (public.get_public_job_details('integrity-platform-role')->'company')->>'phone' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'public_email' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'address' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'municipality' = 'Lefkoşa'
  and public.get_public_job_details('integrity-platform-role')->>'work_location_address' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_name' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_phone' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_email' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_url' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_instructions' is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'work_location_address') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_name') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_phone') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_email') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_url') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_instructions') is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'phone' is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'public_email' is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'address' is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'municipality' = 'Girne',
  'anonymous visitors can see company district but not employer phone, e-mail or street address for any job source'
);

select throws_ok(
  $anon_contact$select phone from public.companies where slug = 'integrity-platform-co'$anon_contact$,
  '42501',
  null,
  'anonymous visitors cannot bypass the detail page and read the company phone column'
);

select throws_ok(
  $anon_company_profile$select profile_description from public.companies
    where slug = 'integrity-platform-co'$anon_company_profile$,
  '42501',
  null,
  'anonymous visitors cannot read raw company profile descriptions with embedded contact data'
);

select throws_ok(
  $anon_override$select phone from public.company_directory_overrides
    where directory_entry_id = 'ChIJIntegrityCompanyEntry001'$anon_override$,
  '42501',
  null,
  'anonymous visitors cannot bypass company-directory overrides to read member phone data'
);

select throws_ok(
  $anon_override_profile$select profile_description from public.company_directory_overrides
    where directory_entry_id = 'ChIJIntegrityCompanyEntry001'$anon_override_profile$,
  '42501',
  null,
  'anonymous visitors cannot read raw directory override profile descriptions with embedded contact data'
);

select ok(
  not (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0) ? 'description')
  and not (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0) ? 'requirements')
  and not (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0) ? 'responsibilities')
  and position('0533 123 45 67' in
    coalesce((((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'summary'), '')) = 0
  and position('integrity-summary@example.test' in
    coalesce((((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'summary'), '')) = 0
  and position('42 Test Caddesi' in
    coalesce((((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'summary'), '')) = 0
  and position('source-summary@example.test' in
    coalesce((((public.search_public_jobs('Integrity Mapped Source Role', null, null, null, 1)->'jobs')->0)->>'summary'), '')) = 0
  and position('0533 987 65 43' in
    coalesce((((public.search_public_jobs('Integrity Mapped Source Role', null, null, null, 1)->'jobs')->0)->>'summary'), '')) = 0
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->'company')->'categories' ? 'Retail'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->'company')->>'website'
    = 'https://platform.example.test',
  'the anonymous search RPC preserves public company metadata while redacting contact data'
);

select ok(
  position('A platform listing used to anchor the public visibility assertions.' in
    coalesce((
      select job_summary
      from public.search_public_job_previews('Integrity Platform Role', null, null, null, 1)
      limit 1
    ), '')) > 0
  and position('integrity-summary@example.test' in
    coalesce((
      select job_summary
      from public.search_public_job_previews('Integrity Platform Role', null, null, null, 1)
      limit 1
    ), '')) = 0
  and position('0533 987 65 43' in
    coalesce((
      select job_summary
      from public.search_public_job_previews('Integrity Mapped Source Role', null, null, null, 1)
      limit 1
    ), '')) = 0
  and position('source-job@example.test' in
    coalesce((
      select job_summary
      from public.search_public_job_previews('Integrity Mapped Source Role', null, null, null, 1)
      limit 1
    ), '')) = 0
  and position('27 Import Sokak' in
    coalesce((
      select job_summary
      from public.search_public_job_previews('Integrity Mapped Source Role', null, null, null, 1)
      limit 1
    ), '')) = 0
  and position('A public imported employer profile.' in
    coalesce((
      select profile_description
      from public.search_public_job_companies()
      where company_slug = 'source-integrity-source-co'
    ), '')) > 0
  and position('source-profile@example.test' in
    coalesce((
      select profile_description
      from public.search_public_job_companies()
      where company_slug = 'source-integrity-source-co'
    ), '')) = 0
  and position('27 Import Sokak' in
    coalesce((
      select profile_description
      from public.search_public_job_companies()
      where company_slug = 'source-integrity-source-co'
    ), '')) = 0,
  'anonymous homepage previews and imported company directory preserve public text but redact embedded contacts'
);

reset role;

-- An unattributed source listing is invisible, yet it still holds its unique
-- (company_id, slug) slot. This documents the operational consequence so the
-- importer's purge-then-insert ordering stays load-bearing.
select ok(
  exists (
    select 1 from public.jobs
    where slug = 'integrity-unmapped-source-role'
      and publication_source = 'source_site'
  ),
  'an unattributed source listing still occupies its slug even though it is unlisted'
);

select is(
  (
    select count(*)::integer
    from public.jobs as j
    where j.publication_source = 'source_site'
      and not exists (
        select 1 from public.job_source_imports as i where i.job_id = j.id
      )
  ),
  1,
  'the unmapped-source detector finds exactly the fixture without provenance'
);

select is(
  (
    select count(*)::integer
    from public.job_source_imports as i
    left join public.jobs as j on j.id = i.job_id
    where j.id is null
  ),
  0,
  'no provenance row can point at a missing job'
);

select is(
  (
    select count(*)::integer
    from public.companies as c
    where c.slug like 'source-%'
      and not exists (select 1 from public.jobs as j where j.company_id = c.id)
  ),
  0,
  'every source employer keeps at least one listing'
);

-- Least-privilege audit: tables that are reachable only through SECURITY
-- DEFINER RPCs must expose no direct grant to the client roles.
select ok(
  not has_table_privilege('anon', 'public.audit_logs', 'SELECT')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'SELECT')
  and not has_table_privilege('anon', 'public.application_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.application_events', 'SELECT')
  and not has_table_privilege('anon', 'public.application_contact_shares', 'SELECT')
  and not has_table_privilege('authenticated', 'public.application_contact_shares', 'SELECT'),
  'audit, event and contact-share tables grant nothing to anon or authenticated'
);

select ok(
  not has_table_privilege('anon', 'public.notification_email_outbox', 'SELECT')
  and not has_table_privilege('authenticated', 'public.notification_email_outbox', 'SELECT')
  and not has_table_privilege('anon', 'public.company_job_package_assignments', 'SELECT')
  and not has_table_privilege('authenticated', 'public.company_job_package_assignments', 'SELECT')
  and not has_table_privilege('anon', 'public.job_source_imports', 'SELECT')
  and not has_table_privilege('authenticated', 'public.job_source_imports', 'SELECT'),
  'outbox, package-assignment and provenance tables grant nothing to anon or authenticated'
);

select ok(
  has_table_privilege('service_role', 'public.notification_email_outbox', 'SELECT')
  and has_table_privilege('service_role', 'public.notification_email_outbox', 'UPDATE'),
  'the notification worker role keeps the access it needs'
);

-- Every public table must have RLS enabled; the audit found no exceptions, and
-- this keeps it that way as new tables land.
select is(
  (
    select count(*)::integer
    from pg_class as c
    join pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and not c.relrowsecurity
  ),
  0,
  'row level security is enabled on every public table'
);

select is(
  (
    select count(*)::integer
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and not exists (
        select 1
        from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg
        where cfg like 'search_path=%'
      )
  ),
  0,
  'every SECURITY DEFINER function pins its search_path'
);

-- The requested index audit, pinned so a refactor cannot silently drop them.
select has_index(
  'public', 'jobs', 'jobs_public_filters_idx',
  array['district', 'job_type', 'workplace_mode', 'published_at'],
  'the published filter index survives'
);

select has_index(
  'public', 'jobs', 'jobs_public_latest_idx',
  array['published_at'],
  'the unfiltered latest-jobs listing keeps its index'
);

select has_index(
  'public', 'jobs', 'jobs_company_status_idx',
  array['company_id', 'status', 'created_at'],
  'the company/status index survives'
);

select has_index(
  'public', 'job_source_imports', 'job_source_imports_pkey',
  array['job_id'],
  'provenance lookups by job_id use the primary key'
);

select has_index(
  'public', 'companies', 'companies_slug_key', array['slug'],
  'employer slug lookups use the unique index'
);

select index_is_unique(
  'public', 'companies', 'companies_slug_key',
  'employer slugs stay unique'
);

-- publication_source is deliberately left unindexed: it is low cardinality and
-- one value dominates the catalogue, so a btree would not be chosen. This guard
-- records the decision rather than leaving it to drift.
select hasnt_index(
  'public', 'jobs', 'jobs_publication_source_idx',
  'no redundant index is added for the low-cardinality publication_source column'
);

select has_index(
  'public', 'jobs', 'jobs_public_search_idx',
  'the full-text search index survives'
);

-- A NOT VALID check constraint still guards new writes but silently skips every
-- pre-existing row, so a constraint left NOT VALID is weaker than it looks.
-- The district constraints were declared NOT VALID for the Gazimağusa -> Mağusa
-- rewrite and then validated in 20261023110000; keep them validated.
select is(
  (
    select count(*)::integer
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and contype = 'c'
      and not convalidated
  ),
  0,
  'no public check constraint is left NOT VALID'
);

select ok(
  not has_function_privilege(
    'anon', 'public.is_public_source_job(uuid)', 'EXECUTE'
  )
  and not has_function_privilege(
    'anon', 'public.claim_notification_email_outbox(integer)', 'EXECUTE'
  ),
  'internal provenance and worker helpers stay unreachable to anonymous visitors'
);

select ok(
  has_function_privilege(
    'anon', 'public.search_public_jobs(text,text,text,text,integer)', 'EXECUTE'
  )
  and has_function_privilege(
    'anon', 'public.get_public_job_details(text)', 'EXECUTE'
  ),
  'the intended public read RPCs stay executable by anonymous visitors'
);

reset role;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;

select ok(
  public.can_view_employer_contacts()
  and (select account_audience from public.profiles
       where id = '91000000-0000-4000-8000-000000000001') = 'candidate'
  and public.get_public_job_details('integrity-platform-role')->>'description'
    like '%WhatsApp CV Başvuru: +90 548 850 53 09%'
  and public.get_public_job_details('integrity-platform-role')->>'requirements'
    like '%Active members can read this requirement.%'
  and public.get_public_job_details('integrity-platform-role')->>'responsibilities'
    like '%Active members can read these responsibilities.%'
  and position('integrity-requirements@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'requirements', '')) > 0
  and position('integrity-work@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'responsibilities', '')) > 0
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'phone'
    = '0533 123 45 67'
  and public.get_public_job_details('integrity-platform-role')->>'work_location_address' = '42 Test Caddesi'
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_name' = 'Integrity Hiring'
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_phone' = '0533 123 45 67'
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_email' = 'integrity-apply@example.test'
  and public.get_public_job_details('integrity-platform-role')->>'application_url' = 'https://apply.example.test/jobs/123'
  and public.get_public_job_details('integrity-platform-role')->>'application_instructions'
    = 'Send CV to 0533 123 45 67 or integrity-apply@example.test.'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'work_location_address')
    = '42 Test Caddesi'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_name')
    = 'Integrity Hiring'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_phone')
    = '0533 123 45 67'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_email')
    = 'integrity-apply@example.test'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_url')
    = 'https://apply.example.test/jobs/123'
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_instructions')
    = 'Send CV to 0533 123 45 67 or integrity-apply@example.test.'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'public_email'
    = 'integrity@company.test'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'address'
    = '42 Test Caddesi'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'municipality'
    = 'Lefkoşa'
  and public.get_public_job_details('integrity-platform-role')->>'summary'
    like '%integrity-summary@example.test%'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description'
    like '%integrity-profile@example.test%'
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'profile_description'
    like '%source-profile@example.test%'
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'phone'
    = '0533 987 65 43'
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'public_email'
    = 'source@company.test'
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'address'
    = '27 Import Sokak'
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'municipality'
    = 'Girne'
  and public.get_public_job_details('integrity-mapped-source-role')->>'description'
    like '%source-job@example.test%'
  and (
    select job_summary like '%integrity-summary@example.test%'
    from public.search_public_job_previews('Integrity Platform Role', null, null, null, 1)
    limit 1
  )
  and (
    select profile_description like '%source-profile@example.test%'
    from public.search_public_job_companies()
    where company_slug = 'source-integrity-source-co'
  ),
  'an active account receives complete job details and verified-company contact information'
);

select is(
  (select phone from public.companies where slug = 'integrity-platform-co'),
  '0533 123 45 67',
  'an active authenticated account can read verified-company contact columns'
);

select is(
  (select phone from public.company_directory_overrides
   where directory_entry_id = 'ChIJIntegrityCompanyEntry001'),
  '0533 123 45 67',
  'an active account can read the approved company directory contact details'
);

reset role;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;

select ok(
  position('Daily inventory and customer support duties.' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) > 0
  and position('+90 548 850 53 09' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'description', '')) = 0
  and public.get_public_job_details('integrity-platform-role')->>'summary'
    like '%A platform listing used to anchor the public visibility assertions.%'
  and public.get_public_job_details('integrity-platform-role')->>'requirements'
    like '%Active members can read this requirement.%'
  and public.get_public_job_details('integrity-platform-role')->>'responsibilities'
    like '%Active members can read these responsibilities.%'
  and public.get_public_job_details('integrity-mapped-source-role')->>'requirements'
    like '%Source requirements remain visible.%'
  and public.get_public_job_details('integrity-mapped-source-role')->>'responsibilities'
    like '%Source responsibilities remain visible.%'
  and position('0533 123 45 67' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'requirements', '')) = 0
  and position('integrity-work@example.test' in
    coalesce(public.get_public_job_details('integrity-platform-role')->>'responsibilities', '')) = 0
  and position('0533 987 65 43' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'requirements', '')) = 0
  and position('source-responsibilities@example.test' in
    coalesce(public.get_public_job_details('integrity-mapped-source-role')->>'responsibilities', '')) = 0
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'phone' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'public_email' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'address' is null
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'municipality' = 'Lefkoşa'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description'
    like '%A public platform employer profile.%'
  and position('integrity-profile@example.test' in
    coalesce((public.get_public_job_details('integrity-platform-role')->'company')->>'profile_description', '')) = 0
  and ((public.get_public_job_details('integrity-platform-role')->'company')->'categories') ? 'Retail'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'website'
    = 'https://platform.example.test'
  and not exists (
    select 1
    from public.search_public_job_previews('Integrity Platform Role', null, null, null, 1)
    where position('integrity-summary@example.test' in coalesce(job_summary, '')) > 0
  )
  and not exists (
    select 1
    from public.search_public_job_companies()
    where company_slug = 'source-integrity-source-co'
      and position('source-profile@example.test' in coalesce(profile_description, '')) > 0
  )
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'phone' is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'public_email' is null
  and (public.get_public_job_details('integrity-mapped-source-role')->'company')->>'address' is null,
  'a suspended account receives only the guest job projection with no employer contacts'
);

select is(
  (
    select count(*)::integer
    from pg_policies
    where schemaname = 'public'
      and tablename = 'companies'
      and policyname = 'companies_read_member_or_admin'
  ),
  0,
  'the legacy company member policy that bypassed profile status is removed'
);

select is(
  (select count(*)::integer from public.companies where slug = 'integrity-platform-co'),
  0,
  'a suspended account with an active company-membership row cannot read verified-company contacts'
);

select is(
  (select count(*)::integer from public.company_directory_overrides
   where directory_entry_id = 'ChIJIntegrityCompanyEntry001'),
  0,
  'a suspended account cannot read company directory overrides'
);

reset role;
select ok(
  exists (
    select 1 from public.candidate_profiles
    where user_id = '91000000-0000-4000-8000-000000000003'
  )
  and exists (
    select 1 from public.company_members
    where company_id = '92000000-0000-4000-8000-000000000002'
      and user_id = '91000000-0000-4000-8000-000000000003'
      and status = 'active'
  )
  and (select account_audience from public.profiles
       where id = '91000000-0000-4000-8000-000000000003') = 'employer',
  'fixture user 3 has candidate evidence and active employer membership with employer selected'
);
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local role authenticated;

-- Inspect the underlying fixture with the trusted worker role. The
-- authenticated employer workspace must not read its own candidate-profile row.
reset role;
set local role service_role;


reset role;
set local role authenticated;
select is(
  public.can_view_employer_contacts(),
  false,
  'dual-workspace employer mode does not grant candidate contact visibility'
);

select ok(
  public.get_public_job_details('integrity-platform-role')->>'work_location_address' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_name' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_phone' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_contact_email' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_url' is null
  and public.get_public_job_details('integrity-platform-role')->>'application_instructions' is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'work_location_address') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_name') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_phone') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_contact_email') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_url') is null
  and (((public.search_public_jobs('Integrity Platform Role', null, null, null, 1)->'jobs')->0)->>'application_instructions') is null,
  'dual-workspace employer mode receives no job application contacts from search or detail RPCs'
);

select is(
  (select phone from public.companies where slug = 'source-integrity-source-co'),
  '0533 987 65 43',
  'active employer member can read its own company record in employer workspace'
);

select is(
  (select phone from public.companies where slug = 'integrity-platform-co'),
  null,
  'employer workspace cannot read another employers direct company contacts'
);

select is(
  (select count(*)::integer from public.company_directory_overrides
   where directory_entry_id = 'ChIJIntegrityCompanyEntry001'),
  0,
  'employer workspace cannot read candidate-only company directory contact overrides'
);

reset role;
select ok(
  (select account_audience from public.profiles
   where id = '91000000-0000-4000-8000-000000000005') = 'employer'
  and exists (
    select 1 from public.candidate_profiles
    where user_id = '91000000-0000-4000-8000-000000000005'
  )
  and not exists (
    select 1 from public.company_members
    where user_id = '91000000-0000-4000-8000-000000000005'
      and status = 'active'
  ),
  'fixture user 5 has legacy candidate profile evidence but no employer membership'
);
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000005","role":"authenticated"}';
set local role authenticated;

-- The candidate profile remains stored, but is deliberately not readable
-- from employer workspace. Verify fixture evidence with service_role, then
-- resume authenticated checks for the actual visibility contract.
reset role;
set local role service_role;


reset role;
set local role authenticated;
select is(
  public.can_view_employer_contacts(),
  false,
  'an account selected as employer cannot view candidate contacts even with a legacy candidate profile'
);

select is(
  (public.get_public_job_details('integrity-platform-role')->'company')->>'phone',
  null,
  'unaffiliated employer account receives no company phone in public job details'
);

select is(
  (select count(*)::integer from public.companies
   where slug = 'integrity-platform-co'),
  0,
  'unaffiliated employer account cannot read another company record directly'
);

select is(
  (select count(*)::integer from public.company_directory_overrides
   where directory_entry_id = 'ChIJIntegrityCompanyEntry001'),
  0,
  'unaffiliated employer account cannot read company directory contact overrides'
);

reset role;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000006","role":"authenticated"}';
set local role authenticated;

select ok(
  (select account_audience from public.profiles
   where id = '91000000-0000-4000-8000-000000000006') = 'candidate'
  and exists (
    select 1 from public.company_members
    where user_id = '91000000-0000-4000-8000-000000000006'
      and status = 'active'
  )
  and public.can_view_employer_contacts()
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'phone'
    = '0533 123 45 67'
  and (public.get_public_job_details('integrity-platform-role')->'company')->>'public_email'
    = 'integrity@company.test'
  and (select count(*)::integer from public.companies
       where slug = 'integrity-platform-co') = 1,
  'an active company member who signs in using candidate mode can view other employers contacts'
);

reset role;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}';
set local role authenticated;

select ok(
  (select count(*)::integer from public.companies
   where slug = 'integrity-platform-co') = 1
  and (select count(*)::integer from public.company_directory_overrides
       where directory_entry_id = 'ChIJIntegrityCompanyEntry001') = 1,
  'an active MFA platform admin retains company and directory access'
);

reset role;
select * from finish();

rollback;
