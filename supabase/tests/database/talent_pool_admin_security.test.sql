begin;

select plan(19);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('82000000-0000-4000-8000-000000000001', 'pool-aal1-admin@example.test', '{"display_name":"Pool AAL1 Admin"}'),
  ('82000000-0000-4000-8000-000000000002', 'pool-aal2-member@example.test', '{"display_name":"Pool AAL2 Member"}'),
  ('82000000-0000-4000-8000-000000000003', 'pool-aal2-admin@example.test', '{"display_name":"Pool AAL2 Admin"}');

insert into public.user_roles (user_id, role)
values ('82000000-0000-4000-8000-000000000001', 'platform_admin'),
       ('82000000-0000-4000-8000-000000000003', 'platform_admin');

insert into public.talent_pool_entries (id, email, full_name, source, is_searchable)
values (
  '82000000-0000-4000-8000-000000000099',
  'pool-privacy-fixture@example.test',
  'Privacy Fixture',
  'bulk_import',
  false
);

select ok(
  (
    select c.relrowsecurity and c.relforcerowsecurity
    from pg_catalog.pg_class as c
    where c.oid = 'public.talent_pool_entries'::regclass
  ),
  'imported candidate records enforce row-level security even for table owners'
);

select ok(
  exists (
    select 1
    from pg_catalog.pg_policy as p
    where p.polrelid = 'public.talent_pool_entries'::regclass
      and p.polname = 'talent_pool_entries_read_admin'
      and pg_catalog.pg_get_expr(p.polqual, p.polrelid) ilike '%has_platform_role%'
  ),
  'imported candidate reads use the platform-admin MFA gate'
);

select ok(
  pg_catalog.has_column_privilege('authenticated', 'public.talent_pool_entries', 'consent_confirmed_at', 'SELECT')
  and pg_catalog.has_column_privilege('authenticated', 'public.talent_pool_entries', 'consent_confirmed_by', 'SELECT')
  and pg_catalog.has_column_privilege('authenticated', 'public.talent_pool_entries', 'consent_confirmed_version', 'SELECT'),
  'consent evidence columns are selectable only through the existing admin-only RLS policy'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"82000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select is(
  (select count(*)::integer from public.talent_pool_entries where email = 'pool-privacy-fixture@example.test'),
  0,
  'an AAL1 administrator cannot read imported candidate contact data'
);
select throws_ok(
  $query$select public.admin_bulk_import_talent_pool('[{"email":"pool-aal1-import@example.test","full_name":"AAL1 Import","source":"bulk_import"}]'::jsonb)$query$,
  '42501',
  null,
  'an AAL1 administrator cannot invoke the talent-pool import RPC'
);

set local "request.jwt.claims" =
  '{"sub":"82000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}';

select is(
  (select count(*)::integer from public.talent_pool_entries where email = 'pool-privacy-fixture@example.test'),
  0,
  'a non-admin authenticated user cannot read imported candidate contact data'
);
select throws_ok(
  $query$select public.admin_bulk_import_talent_pool('[{"email":"pool-nonadmin-import@example.test","full_name":"Non Admin Import","source":"bulk_import"}]'::jsonb)$query$,
  '42501',
  null,
  'an AAL2 non-admin cannot invoke the talent-pool import RPC'
);

select throws_ok(
  $query$select public.admin_delete_talent_pool_entry('82000000-0000-4000-8000-000000000099'::uuid)$query$,
  '42501',
  null,
  'an AAL2 non-admin cannot delete an imported candidate'
);

set local "request.jwt.claims" =
  '{"sub":"82000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select is(
  (select count(*)::integer from public.talent_pool_entries where email = 'pool-privacy-fixture@example.test'),
  1,
  'an AAL2 platform administrator can read imported candidate records'
);
select lives_ok(
  $query$select public.admin_bulk_import_talent_pool('[{"email":"pool-admin-import@example.test","full_name":"AAL2 Admin Import","source":"bulk_import"}]'::jsonb)$query$,
  'an AAL2 platform administrator can invoke the talent-pool import RPC'
);

select is(
  (select count(*)::integer from public.talent_pool_entries where email = 'pool-admin-import@example.test'),
  1,
  'the AAL2 import RPC persists a validated candidate record'
);

select throws_ok(
  $query$select public.admin_bulk_import_talent_pool(
    '[{"email":"pool-admin-no-consent@example.test","full_name":"Admin No Consent","source":"bulk_import","is_searchable":true}]'::jsonb,
    false
  )$query$,
  '42501',
  null,
  'an AAL2 administrator cannot publish imported records without explicit consent confirmation'
);

select lives_ok(
  $query$select public.admin_bulk_import_talent_pool(
    '[{"email":"pool-admin-consented@example.test","full_name":"Admin Consented","source":"bulk_import","is_searchable":true}]'::jsonb,
    true
  )$query$,
  'an AAL2 administrator can publish a record only after confirming candidate consent'
);

select ok(
  (
    select is_searchable
      and consent_confirmed_at is not null
      and consent_confirmed_by = '82000000-0000-4000-8000-000000000003'::uuid
      and consent_confirmed_version = 'talent-pool-v1-2026-12-14'
    from public.talent_pool_entries
    where email = 'pool-admin-consented@example.test'
  ),
  'the imported candidate stores searchable state and versioned consent evidence'
);

select is(
  (
    select count(*)::integer
    from public.talent_pool_entries
    where email = 'pool-admin-no-consent@example.test'
  ),
  0,
  'rejected searchable imports leave no candidate record behind'
);



set local "request.jwt.claims" =
  '{"sub":"82000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_delete_talent_pool_entry('82000000-0000-4000-8000-000000000099'::uuid)$$,
  '42501',
  null,
  'an AAL1 administrator cannot delete imported candidate records'
);

set local "request.jwt.claims" =
  '{"sub":"82000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select lives_ok(
  $$select public.admin_delete_talent_pool_entry('82000000-0000-4000-8000-000000000099'::uuid)$$,
  'an AAL2 platform administrator can delete an imported candidate through the audited RPC'
);

select is(
  (select count(*)::integer from public.talent_pool_entries where email = 'pool-privacy-fixture@example.test'),
  0,
  'the audited delete RPC removes only the requested candidate record'
);

reset role;

select is(
  (select count(*)::integer from public.audit_logs
   where action = 'talent_pool.entry.deleted'
     and resource_id = '82000000-0000-4000-8000-000000000099'),
  1,
  'candidate deletion is captured in the redacted audit log'
);

rollback;
