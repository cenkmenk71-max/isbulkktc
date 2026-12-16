begin;

select plan(48);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('63000000-0000-4000-8000-000000000001', 'workspace-candidate@example.test',
    '{"display_name":"Workspace Candidate","account_type":"candidate"}'),
  ('63000000-0000-4000-8000-000000000002', 'workspace-employer@example.test',
    '{"display_name":"Workspace Employer","account_type":"employer"}'),
  ('63000000-0000-4000-8000-000000000003', 'workspace-dual@example.test',
    '{"display_name":"Workspace Dual","account_type":"candidate"}'),
  ('63000000-0000-4000-8000-000000000004', 'workspace-unclassified@example.test',
    '{"display_name":"Workspace Unclassified"}'),
  ('63000000-0000-4000-8000-000000000005', 'workspace-admin@example.test',
    '{"display_name":"Workspace Admin"}'),
  ('63000000-0000-4000-8000-000000000006', 'workspace-legacy-audience@example.test',
    '{"display_name":"Workspace Legacy Audience"}');

insert into public.user_roles (user_id, role)
values ('63000000-0000-4000-8000-000000000005', 'platform_admin');

update public.profiles
set account_audience = 'candidate'
where id in (
  '63000000-0000-4000-8000-000000000001',
  '63000000-0000-4000-8000-000000000003'
);

update public.profiles
set account_audience = 'employer'
where id = '63000000-0000-4000-8000-000000000002';

-- This legacy account has a server-selected employer audience but has not yet
-- created a company membership. The migration must preserve its workspace.
update public.profiles
set account_audience = 'employer'
where id = '63000000-0000-4000-8000-000000000006';

-- Simulate a pre-existing profile being present when the migration's
-- idempotent legacy-audience backfill runs.
insert into public.user_account_types (
  user_id, account_type, status, source
)
select
  profile.id,
  profile.account_audience::public.account_type,
  case when profile.status = 'active'
       then 'active'::public.account_type_status
       else 'suspended'::public.account_type_status
  end,
  'legacy_account_audience'
from public.profiles as profile
where profile.id = '63000000-0000-4000-8000-000000000006'
  and profile.account_audience in ('candidate', 'employer')
on conflict (user_id, account_type) do nothing;

select ok(
  exists (
    select 1
    from public.user_account_types
    where user_id = '63000000-0000-4000-8000-000000000006'
      and account_type = 'employer'
      and status = 'active'
      and source = 'legacy_account_audience'
  )
  and not exists (
    select 1 from public.company_members
    where user_id = '63000000-0000-4000-8000-000000000006'
  ),
  'legacy selected employer audience is preserved even before a company membership exists'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000006","role":"authenticated"}';

select ok(
  public.has_selected_employer_workspace(),
  'a legacy employer account can enter its selected employer workspace before creating a company'
);

select lives_ok(
  $$select public.create_company('Workspace Legacy Employer Ltd', 'workspace-legacy-employer-ltd')$$,
  'a legacy employer account can create its first company after migration backfill'
);

reset role;

-- Candidate-only identity: the sign-up trigger records its type, while the
-- explicit activation RPC creates the candidate marker used by contact sharing.
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::integer from public.user_account_types),
  1,
  'a candidate signup creates exactly one persistent candidate workspace'
);

select ok(
  public.has_selected_candidate_workspace(),
  'candidate-only account has its candidate workspace selected'
);

select ok(
  not public.can_view_employer_contacts(),
  'candidate account without a candidate profile marker cannot view private employer contacts'
);

select lives_ok(
  $$select public.activate_user_account_type('candidate'::public.account_type)$$,
  'candidate can activate its own workspace idempotently'
);

select ok(
  public.can_view_employer_contacts(),
  'selected active candidate with its own profile marker can view employer contacts'
);

select is(
  (select count(*)::integer
   from public.candidate_profiles
   where user_id = (select auth.uid())),
  1,
  'candidate activation creates the minimal candidate profile marker'
);

reset role;

-- Employer-only identity: employer workspace selection is distinct from a
-- company membership. The secure create_company RPC establishes that membership.
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000002","role":"authenticated"}';

select ok(
  public.has_selected_employer_workspace(),
  'employer-only account has its employer workspace selected'
);

select ok(
  not public.has_selected_candidate_workspace(),
  'employer-only account has no candidate workspace'
);

select ok(
  not public.can_view_employer_contacts(),
  'employer-only account cannot view other employers private contacts'
);

select lives_ok(
  $$select public.create_company('Workspace Employer Ltd', 'workspace-employer-ltd')$$,
  'selected employer workspace can create its first company'
);

select ok(
  public.is_active_company_member(
    (select id from public.companies where slug = 'workspace-employer-ltd'),
    array['owner']::public.company_role[]
  ),
  'company creation establishes a separately scoped active owner membership'
);

select is(
  (select count(*)::integer
   from public.companies
   where slug = 'workspace-employer-ltd'),
  1,
  'employer can read the company it owns in employer context'
);

reset role;

-- Dual identity: both persistent memberships coexist; selected context alone
-- decides which surface is available, while company_members still scopes access.
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000003","role":"authenticated"}';

select ok(
  public.has_selected_candidate_workspace(),
  'dual account begins in its explicitly selected candidate workspace'
);

select ok(
  not public.can_view_employer_contacts(),
  'candidate type alone does not grant contact access before its candidate profile is initialized'
);

select lives_ok(
  $$select public.activate_user_account_type('candidate'::public.account_type)$$,
  'dual account can initialize its candidate workspace'
);

select ok(
  public.can_view_employer_contacts(),
  'dual account can view employer contacts while candidate workspace is selected'
);

select lives_ok(
  $$select public.activate_user_account_type('employer'::public.account_type)$$,
  'the same auth identity can add and select the employer workspace'
);

select ok(
  public.has_selected_employer_workspace(),
  'dual account now has its employer workspace selected'
);

select ok(
  not public.has_selected_candidate_workspace(),
  'candidate workspace is not selected while employer context is active'
);

select ok(
  not public.can_view_employer_contacts(),
  'dual account in employer context cannot see other employers private contacts'
);

select lives_ok(
  $$select public.create_company('Workspace Dual Ltd', 'workspace-dual-ltd')$$,
  'dual account can create a company in its selected employer workspace'
);

select ok(
  public.is_active_company_member(
    (select id from public.companies where slug = 'workspace-dual-ltd'),
    array['owner']::public.company_role[]
  ),
  'dual account company access still requires its own active company_members row'
);

select lives_ok(
  $$select public.activate_user_account_type('candidate'::public.account_type)$$,
  'dual account can switch back to candidate without deleting employer membership'
);

select ok(
  public.has_selected_candidate_workspace(),
  'candidate workspace is selected after switching back'
);

select ok(
  not public.has_selected_employer_workspace(),
  'employer workspace is not selected after switching to candidate'
);

select ok(
  public.can_view_employer_contacts(),
  'dual account regains candidate contact access only after selecting candidate context'
);

select ok(
  not public.is_active_company_member(
    (select id from public.companies where slug = 'workspace-dual-ltd'),
    array['owner']::public.company_role[]
  ),
  'company membership does not grant employer data access while candidate context is selected'
);

select is(
  (select count(*)::integer
   from public.companies
   where slug = 'workspace-dual-ltd'),
  0,
  'candidate context cannot read the dual account own pending company as an employer resource'
);

select throws_ok(
  $$select public.create_company('Wrong Context Ltd', 'wrong-context-ltd')$$,
  '42501',
  null,
  'an active employer membership cannot create a company while candidate context is selected'
);

select lives_ok(
  $$select public.activate_user_account_type('employer'::public.account_type)$$,
  'dual account can switch back to employer context'
);

select is(
  (select count(*)::integer
   from public.companies
   where slug = 'workspace-dual-ltd'),
  1,
  'dual account can again read its own company in employer context'
);

reset role;

-- MFA-gated administration: an AAL1 platform administrator cannot inspect or
-- change classifications, while AAL2 can distinguish dual and unclassified users.
set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_list_user_account_types(null, 'all', 100, 0)$$,
  '42501',
  null,
  'AAL1 administrator cannot list account classifications'
);

select throws_ok(
  $$select public.admin_set_user_account_type(
      '63000000-0000-4000-8000-000000000004',
      'candidate'::public.account_type,
      true
    )$$,
  '42501',
  null,
  'AAL1 administrator cannot assign a workspace'
);

set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}';

select ok(
  exists (
    select 1
    from pg_catalog.jsonb_array_elements(
      public.admin_list_user_account_types(null, 'both', 100, 0)->'items'
    ) as entries(item)
    where item->>'userId' = '63000000-0000-4000-8000-000000000003'
      and item->'accountTypes' @> '["candidate","employer"]'::jsonb
  ),
  'AAL2 administrator sees the dual account with both active workspace types'
);

select ok(
  exists (
    select 1
    from pg_catalog.jsonb_array_elements(
      public.admin_list_user_account_types(null, 'unclassified', 100, 0)->'items'
    ) as entries(item)
    where item->>'userId' = '63000000-0000-4000-8000-000000000004'
  ),
  'AAL2 administrator can identify accounts with no evidence-backed workspace'
);

select lives_ok(
  $$select public.admin_set_user_account_type(
      '63000000-0000-4000-8000-000000000004',
      'candidate'::public.account_type,
      true
    )$$,
  'AAL2 administrator can assign a workspace to an active unclassified user'
);

reset role;

select ok(
  exists (
    select 1 from public.user_account_types
    where user_id = '63000000-0000-4000-8000-000000000004'
      and account_type = 'candidate'
      and status = 'active'
      and source = 'admin'
  ),
  'administrator assignment is persisted with explicit admin provenance'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}';

select ok(
  exists (
    select 1 from public.candidate_profiles
    where user_id = '63000000-0000-4000-8000-000000000004'
  ),
  'administrator candidate assignment creates the minimal candidate marker'
);

select is(
  (select account_audience from public.profiles
   where id = '63000000-0000-4000-8000-000000000004'),
  null,
  'administrator assignment does not silently choose the users active workspace'
);

select lives_ok(
  $$select public.admin_set_user_account_type(
      '63000000-0000-4000-8000-000000000003',
      'candidate'::public.account_type,
      false
    )$$,
  'AAL2 administrator can suspend one workspace without deleting the other'
);

set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000003","role":"authenticated"}';

select throws_ok(
  $$select public.activate_user_account_type('candidate'::public.account_type)$$,
  '42501',
  null,
  'a self-activation attempt cannot reactivate an administrator-suspended workspace'
);

set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}';

select ok(
  exists (
    select 1
    from pg_catalog.jsonb_array_elements(
      public.admin_list_user_account_types(null, 'suspended', 100, 0)->'items'
    ) as entries(item)
    where item->>'userId' = '63000000-0000-4000-8000-000000000003'
      and item->'suspendedTypes' @> '["candidate"]'::jsonb
  ),
  'AAL2 administrator can filter users with suspended workspace types'
);

reset role;

select is(
  (select count(*)::integer
   from public.audit_logs
   where actor_id = '63000000-0000-4000-8000-000000000005'
     and resource_type = 'user_account_type'),
  2,
  'workspace assignment and suspension both produce admin audit records'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"63000000-0000-4000-8000-000000000001","role":"authenticated"}';

select ok(
  not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'applications'
      and policyname = 'applications_read_consolidated'
  ),
  'the legacy permissive applications policy is removed before workspace policies apply'
);

select is(
  (select count(*)::integer from public.user_account_types),
  1,
  'an authenticated user can read only their own persistent workspace rows'
);

reset role;
select * from finish();
rollback;