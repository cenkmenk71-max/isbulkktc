begin;

-- This suite is independent of seed data: remove every profile/user it touches
-- so the digest-recipient count reflects only the four fixtures inserted below;
-- the transaction rolls back. Profiles are inserted explicitly (not via the
-- `on_auth_user_created` trigger) so status and email_confirmed_at are
-- deterministic regardless of trigger behaviour in the target stack.
delete from public.notification_email_outbox;
delete from public.application_events;
delete from public.applications;
delete from public.notification_email_outbox;
delete from public.notifications;
delete from public.jobs;
delete from public.companies;
delete from public.profiles
where id in (
  '83000000-0000-4000-8000-000000000001',
  '83000000-0000-4000-8000-000000000002',
  '83000000-0000-4000-8000-000000000003',
  '83000000-0000-4000-8000-000000000004'
);
delete from auth.users
where id in (
  '83000000-0000-4000-8000-000000000001',
  '83000000-0000-4000-8000-000000000002',
  '83000000-0000-4000-8000-000000000003',
  '83000000-0000-4000-8000-000000000004'
);

select plan(13);

-- The engagement digest is the only promotional family, so its consent gate has
-- to hold independently of any seed data: these rows are inserted inside the
-- transaction and rolled back with it. Profiles are inserted explicitly below
-- with deterministic status values; `on_auth_user_created` is not relied upon.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (
    '83000000-0000-4000-8000-000000000001',
    'subscriber@example.test',
    pg_catalog.now(),
    '{"display_name":"Subscriber One","locale":"en"}'
  ),
  (
    '83000000-0000-4000-8000-000000000002',
    'unconfirmed@example.test',
    null,
    '{"display_name":"Unconfirmed One","locale":"tr"}'
  ),
  (
    '83000000-0000-4000-8000-000000000003',
    'suspended@example.test',
    pg_catalog.now(),
    '{"display_name":"Suspended One","locale":"tr"}'
  ),
  (
    '83000000-0000-4000-8000-000000000004',
    'second@example.test',
    pg_catalog.now(),
    '{"display_name":"Second One","locale":"de"}'
  );

insert into public.profiles (id, display_name, locale, status) values
  ('83000000-0000-4000-8000-000000000001', 'Subscriber One', 'en', 'active'),
  ('83000000-0000-4000-8000-000000000002', 'Unconfirmed One', 'tr', 'active'),
  ('83000000-0000-4000-8000-000000000003', 'Suspended One', 'tr', 'suspended'),
  ('83000000-0000-4000-8000-000000000004', 'Second One', 'de', 'active');

-- The opt-out table is not reachable with the publishable key, so the negative
-- privilege assertions below have to be checked before any row exists.
select ok(
  not has_table_privilege('anon', 'public.email_engagement_optouts', 'SELECT'),
  'the opt-out list is not readable with the publishable key'
);

select ok(
  not has_table_privilege('authenticated', 'public.email_engagement_optouts', 'INSERT'),
  'an authenticated session cannot write opt-outs directly'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.list_engagement_recipients(uuid, integer)',
    'EXECUTE'
  ),
  'the digest worker may list recipients'
);

select is(
  (select count(*)::integer from public.list_engagement_recipients(null, 100)),
  2,
  'only active profiles with a confirmed mailbox are digest recipients'
);

select is(
  (select locale from public.list_engagement_recipients(null, 100)
   where user_id = '83000000-0000-4000-8000-000000000001'),
  'en',
  'the recipient carries their own locale for localized copy'
);

select throws_ok(
  $$select public.opt_out_engagement('not-an-email', null)$$,
  '22023',
  null,
  'an invalid address cannot be recorded as an opt-out'
);

select lives_ok(
  $$select public.opt_out_engagement('  Subscriber@Example.TEST  ', 'email_link')$$,
  'a valid address is recorded as an opt-out'
);

select is(
  (select email from public.email_engagement_optouts
   where email = 'subscriber@example.test'),
  'subscriber@example.test',
  'the stored opt-out address is normalised to lower case and trimmed'
);

select is(
  (select count(*)::integer from public.list_engagement_recipients(null, 100)),
  1,
  'an opted-out address is excluded from the next digest batch'
);

select lives_ok(
  $$select public.opt_out_engagement('subscriber@example.test', 'email_link')$$,
  'opting out twice is idempotent rather than an error'
);

-- Keyset pagination: the first page must be resumable without skipping rows.
select is(
  (select count(*)::integer
   from public.list_engagement_recipients(
     (select user_id from public.list_engagement_recipients(null, 1)),
     100
   )),
  0,
  'the batch cursor resumes after the last returned user id'
);

-- ---------------------------------------------------------------------------
-- The in-body `auth.role()` guard is the second line of defence. The grant
-- alone would stop a client caller, so the assertions above cannot tell a
-- guarded body from an unguarded one: to prove the body re-checks the role,
-- hand `anon` EXECUTE inside this transaction and confirm the call still fails
-- closed. That is the exact leak that shipped once through `pg_default_acl`
-- (AGENTS.md). The grant is rolled back with the transaction.
-- ---------------------------------------------------------------------------

grant execute on function public.list_engagement_recipients(uuid, integer) to anon;
grant execute on function public.opt_out_engagement(text, text) to anon;

set local "request.jwt.claims" = '{"role":"anon"}';
set local role anon;

select throws_ok(
  $$select * from public.list_engagement_recipients(null, 100)$$,
  '42501',
  null,
  'the recipient list re-checks the role in its own body even when anon holds EXECUTE'
);

select throws_ok(
  $$select public.opt_out_engagement('attacker@example.test', null)$$,
  '42501',
  null,
  'recording an opt-out re-checks the role in its own body even when anon holds EXECUTE'
);

reset role;

select * from finish();

rollback;
