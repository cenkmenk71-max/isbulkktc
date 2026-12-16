begin;

select plan(41);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('91000000-0000-4000-8000-000000000001', 'pool-candidate-one@example.test', '{"display_name":"Pool Candidate One"}'),
  ('91000000-0000-4000-8000-000000000002', 'pool-candidate-private@example.test', '{"display_name":"Pool Candidate Private"}'),
  ('92000000-0000-4000-8000-000000000001', 'pool-company-owner@example.test', '{"display_name":"Pool Company Owner"}'),
  ('93000000-0000-4000-8000-000000000001', 'pool-platform-admin@example.test', '{"display_name":"Pool Platform Admin"}');

insert into public.user_roles (user_id, role)
values ('93000000-0000-4000-8000-000000000001', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
values (
  '90000000-0000-4000-8000-000000000001',
  'Talent Pool Test Company',
  'talent-pool-test-company',
  'verified'
);

insert into public.company_members (company_id, user_id, membership_role, status)
values (
  '90000000-0000-4000-8000-000000000001',
  '92000000-0000-4000-8000-000000000001',
  'owner',
  'active'
);

update public.profiles
set account_audience = 'employer'
where id = '92000000-0000-4000-8000-000000000001';

insert into public.candidate_profiles (
  user_id, headline, location, skills, summary, phone, salary_expectation,
  experience, education, languages, certifications
)
values
(
  '91000000-0000-4000-8000-000000000001',
  'Senior React Engineer',
  'Lefkoşa',
  array['React', 'TypeScript', 'PostgreSQL'],
  'Senior software engineer with enterprise application experience.',
  '+90 555 111 22 33',
  '90,000 TRY',
  '[{"role":"Senior Engineer","organization":"Example Systems","startDate":"2021","endDate":"2026","description":"Built production software."}]'::jsonb,
  '[{"institution":"Lefke European University","qualification":"BSc","field":"Computer Science"}]'::jsonb,
  '[{"name":"English","proficiency":"C1"}]'::jsonb,
  '[{"name":"Cloud Certificate","issuer":"Example Academy"}]'::jsonb
),
(
  '91000000-0000-4000-8000-000000000002',
  'Private Accountant',
  'Girne',
  array['Accounting', 'Excel'],
  'Experienced accountant with finance operations experience.',
  '+90 555 222 33 44',
  '55,000 TRY',
  '[]'::jsonb,
  '[]'::jsonb,
  '[]'::jsonb,
  '[]'::jsonb
);

update public.profiles
set account_audience = 'candidate'
where id in (
  '91000000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000002'
);

select is(
  (select visibility from public.candidate_profiles
   where user_id = '91000000-0000-4000-8000-000000000001'),
  'private',
  'new candidate profiles are private by default'
);

select throws_ok(
  $$update public.candidate_profiles
    set visibility = 'public'
    where user_id = '91000000-0000-4000-8000-000000000002'$$,
  '23514',
  null,
  'the database rejects public visibility without versioned consent evidence'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$update public.candidate_profiles
    set visibility = 'public'
    where user_id = (select auth.uid())$$,
  '42501',
  null,
  'candidates cannot set visibility through direct table updates'
);

select throws_ok(
  $$select public.set_candidate_talent_pool_visibility(true, false)$$,
  '42501',
  null,
  'the consent RPC rejects publication without an affirmative consent assertion'
);

select lives_ok(
  $$select public.set_candidate_talent_pool_visibility(true, true)$$,
  'the profile owner can publish only through the consent-confirming RPC'
);

select ok(
  exists (
    select 1
    from public.candidate_profiles
    where user_id = (select auth.uid())
      and visibility = 'public'
      and talent_pool_consent_at is not null
      and talent_pool_consent_version = 'talent-pool-v1-2026-12-14'
      and talent_pool_consent_withdrawn_at is null
  ),
  'publishing stores the affirmative consent timestamp and version'
);

set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select is(
  (select count(*)::integer
   from public.candidate_profiles
   where user_id = '91000000-0000-4000-8000-000000000001'),
  0,
  'another candidate cannot read a public profile directly from the base table'
);

set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (select count(*)::integer
   from public.candidate_profiles
   where user_id = '91000000-0000-4000-8000-000000000001'),
  0,
  'an employer cannot read candidate profile rows or hidden contact and salary columns directly'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  false,
  'a verified company without an active package receives preview access only'
);

select ok(
  (
    public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0
  ) ? 'maskedLabel'
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'id'
  )
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'fullName'
  )
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'email'
  )
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'phone'
  ),
  'limited previews expose only a masked label and non-identifying professional hints'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'totalCount')::integer,
  1,
  'the limited preview counts only candidates with current consent'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001',
    'React',
    'Lefkoşa',
    'React'
  )->>'totalCount')::integer,
  1,
  'the masked preview also applies search, district and skill filters without disclosing identity'
);

reset role;

insert into public.job_packages (
  id, code, display_name, description, max_active_jobs, job_duration_days, is_active
)
values (
  '95000000-0000-4000-8000-000000000001',
  'talent-pool-test',
  'Talent Pool Test Package',
  'Test package for database access controls.',
  5,
  30,
  true
);

insert into public.company_job_package_assignments (
  id, company_id, package_id, max_active_jobs_snapshot,
  job_duration_days_snapshot, assigned_by, starts_at
)
values (
  '96000000-0000-4000-8000-000000000001',
  '90000000-0000-4000-8000-000000000001',
  '95000000-0000-4000-8000-000000000001',
  5,
  30,
  '93000000-0000-4000-8000-000000000001',
  pg_catalog.now() - interval '1 minute'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  false,
  'an active package without a live published listing is insufficient for full access'
);

reset role;

insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, district, status,
  reviewed_by, reviewed_at, published_at, expires_at
)
values (
  '97000000-0000-4000-8000-000000000001',
  '90000000-0000-4000-8000-000000000001',
  '92000000-0000-4000-8000-000000000001',
  'Software Engineer',
  'talent-pool-test-engineer',
  'A valid published test job for talent pool access.',
  pg_catalog.repeat('This is a test job description with enough detail. ', 2),
  'full_time',
  'hybrid',
  'Lefkoşa',
  'published',
  '93000000-0000-4000-8000-000000000001',
  pg_catalog.now(),
  pg_catalog.now() - interval '1 minute',
  pg_catalog.now() + interval '30 days'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  true,
  'a verified owner with an active package and a live published listing receives full access'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'totalCount')::integer,
  1,
  'the full talent pool contains only the consented public member'
);

select ok(
  not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'email'
  )
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'phone'
  )
  and not (
    (public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')->'items'->0) ? 'salaryExpectation'
  ),
  'full profile search never returns contact details, CV text or salary expectations'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001',
    'React',
    'Lefkoşa',
    'React',
    null,
    null,
    null,
    25,
    0
  )->>'totalCount')::integer,
  1,
  'search, district and skill filters are applied consistently on the server'
);

select is(
  (select email from public.get_candidate_contact(
    '90000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001'
  )),
  'pool-candidate-one@example.test',
  'an eligible employer can request the contact email of a consented public member'
);

select is(
  (select phone from public.get_candidate_contact(
    '90000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001'
  )),
  '+90 555 111 22 33',
  'the separate contact action returns the candidate phone only after authorization'
);

select throws_ok(
  $query$select * from public.get_candidate_contact(
      '90000000-0000-4000-8000-000000000001',
      '91000000-0000-4000-8000-000000000002'
    )$query$,
  '42501',
  null,
  'an employer cannot contact a candidate who remains private'
);

reset role;

select is(
  (select count(*)::integer
   from public.audit_logs
   where action = 'candidate.talent_pool.contact_viewed'
     and resource_id = '91000000-0000-4000-8000-000000000001'
     and metadata_redacted->>'company_id' = '90000000-0000-4000-8000-000000000001'),
  2,
  'each contact detail disclosure creates a company-linked audit event'
);

-- The full-access gate must fail closed when any employer entitlement changes.
update public.companies
set verification_status = 'pending'
where id = '90000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  false,
  'an unverified company cannot receive full talent-pool access'
);

reset role;
update public.companies
set verification_status = 'verified'
where id = '90000000-0000-4000-8000-000000000001';

update public.company_job_package_assignments
set expires_at = pg_catalog.now() - interval '1 second'
where id = '96000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  false,
  'an expired package assignment cannot unlock full talent-pool access'
);

reset role;
update public.company_job_package_assignments
set expires_at = null
where id = '96000000-0000-4000-8000-000000000001';

update public.jobs
set expires_at = pg_catalog.now() - interval '1 second'
where id = '97000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'fullAccess')::boolean,
  false,
  'a company without a currently live published job cannot receive full talent-pool access'
);

reset role;
update public.jobs
set expires_at = pg_catalog.now() + interval '30 days'
where id = '97000000-0000-4000-8000-000000000001';

update public.company_members
set status = 'suspended'
where company_id = '90000000-0000-4000-8000-000000000001'
  and user_id = '92000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $query$select public.list_company_talent_pool('90000000-0000-4000-8000-000000000001')$query$,
  '42501',
  null,
  'a suspended company member cannot search the talent pool'
);

reset role;
update public.company_members
set status = 'active'
where company_id = '90000000-0000-4000-8000-000000000001'
  and user_id = '92000000-0000-4000-8000-000000000001';

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  public.set_candidate_talent_pool_visibility(false, false),
  'private',
  'a candidate can withdraw talent-pool consent at any time'
);

select ok(
  exists (
    select 1 from public.candidate_profiles
    where user_id = (select auth.uid())
      and visibility = 'private'
      and talent_pool_consent_withdrawn_at is not null
  ),
  'withdrawal records its timestamp and hides the profile'
);

reset role;

select is(
  (select count(*)::integer
   from public.audit_logs
   where action = 'candidate.talent_pool.consent_withdrawn'
     and resource_id = '91000000-0000-4000-8000-000000000001'),
  1,
  'candidate consent withdrawal is recorded in the platform audit log'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001'
  )->>'totalCount')::integer,
  0,
  'withdrawing consent removes the member from employer search immediately'
);

select throws_ok(
  $$select * from public.get_candidate_contact(
      '90000000-0000-4000-8000-000000000001',
      '91000000-0000-4000-8000-000000000001'
    )$$,
  '42501',
  null,
  'withdrawing consent blocks subsequent contact requests'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"93000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $query$select public.admin_bulk_import_talent_pool(
    '[{"email":"pool-external-no-consent@example.test","full_name":"External No Consent","source":"bulk_import","is_searchable":true}]'::jsonb,
    false
  )$query$,
  '42501',
  null,
  'the admin cannot publish an external import without an affirmative consent confirmation'
);

select lives_ok(
  $query$select public.admin_bulk_import_talent_pool(
    '[{"email":"pool-external-consented@example.test","full_name":"External Consented","phone":"+90 555 333 44 55","headline":"External Data Analyst","location":"Girne","skills":["SQL","Excel"],"source":"bulk_import","is_searchable":true}]'::jsonb,
    true
  )$query$,
  'an AAL2 platform admin can import an external candidate after confirming consent'
);

select ok(
  exists (
    select 1
    from public.talent_pool_entries
    where email = 'pool-external-consented@example.test'
      and is_searchable
      and consent_confirmed_at is not null
      and consent_confirmed_by = '93000000-0000-4000-8000-000000000001'::uuid
      and consent_confirmed_version = 'talent-pool-v1-2026-12-14'
  ),
  'the external candidate stores the administrator, timestamp and consent version'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (
    select count(*)::integer
    from jsonb_array_elements(
      public.list_company_talent_pool(
        '90000000-0000-4000-8000-000000000001'
      )->'items'
    ) as listed(item)
    where listed.item->>'candidateType' = 'external'
      and listed.item->>'id' is not null
  ),
  1,
  'the eligible employer receives the external candidate identifier from the gated talent-pool RPC'
);

select set_config(
  'test.external_candidate_id',
  coalesce((
    select listed.item->>'id'
    from jsonb_array_elements(
      public.list_company_talent_pool(
        '90000000-0000-4000-8000-000000000001'
      )->'items'
    ) as listed(item)
    where listed.item->>'candidateType' = 'external'
    limit 1
  ), ''),
  true
);

select is(
  (select email from public.get_external_candidate_contact(
    '90000000-0000-4000-8000-000000000001',
    nullif(current_setting('test.external_candidate_id'), '')::uuid
  )),
  'pool-external-consented@example.test',
  'an eligible employer can request contact details for an explicitly consented external record'
);

reset role;

select is(
  (select count(*)::integer
   from public.audit_logs
   where action = 'candidate.talent_pool.contact_viewed'
     and resource_type = 'talent_pool_entry'
     and resource_id = (select id from public.talent_pool_entries where email = 'pool-external-consented@example.test')),
  1,
  'external candidate contact disclosure is audited'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select lives_ok(
  $$select public.set_candidate_talent_pool_visibility(true, true)$$,
  'a candidate can grant consent again after previously withdrawing it'
);

reset role;

insert into auth.users (id, email, raw_user_meta_data)
select
  ('94000000-0000-4000-8000-' || pg_catalog.lpad(n::text, 12, '0'))::uuid,
  'pool-pagination-' || n::text || '@example.test',
  pg_catalog.jsonb_build_object('display_name', 'Pool Pagination ' || pg_catalog.lpad(n::text, 2, '0'))
from pg_catalog.generate_series(1, 26) as n;

insert into public.candidate_profiles (
  user_id, headline, location, skills, visibility,
  talent_pool_consent_at, talent_pool_consent_version
)
select
  ('94000000-0000-4000-8000-' || pg_catalog.lpad(n::text, 12, '0'))::uuid,
  'Pagination Test Engineer ' || n::text,
  'Lefkoşa',
  array['React', 'SQL']::text[],
  'public',
  pg_catalog.now(),
  'talent-pool-v1-2026-12-14'
from pg_catalog.generate_series(1, 26) as n;

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"92000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001',
    null, null, null, null, null, null, 25, 0
  )->>'totalCount')::integer,
  28,
  'full candidate-pool pagination returns the exact filtered total'
);

select is(
  pg_catalog.jsonb_array_length(
    public.list_company_talent_pool(
      '90000000-0000-4000-8000-000000000001',
      null, null, null, null, null, null, 25, 0
    )->'items'
  ),
  25,
  'the first employer talent-pool page is bounded to 25 profiles'
);

select is(
  pg_catalog.jsonb_array_length(
    public.list_company_talent_pool(
      '90000000-0000-4000-8000-000000000001',
      null, null, null, null, null, null, 25, 25
    )->'items'
  ),
  3,
  'the second employer talent-pool page contains the remaining profiles'
);

select is(
  (public.list_company_talent_pool(
    '90000000-0000-4000-8000-000000000001',
    'Pool Pagination 07',
    null, null, null, null, null, 25, 0
  )->>'totalCount')::integer,
  1,
  'the server-side name search narrows the candidate list'
);

reset role;
select * from finish();
rollback;
