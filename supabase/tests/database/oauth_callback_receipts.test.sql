begin;

select plan(8);

select has_table('public', 'oauth_callback_receipts', 'receipt table exists');

select ok(
  (select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='oauth_callback_receipts'),
  'RLS is enabled'
);

select ok(not has_table_privilege('anon', 'public.oauth_callback_receipts', 'select'),
  'anon cannot read receipts');
select ok(not has_table_privilege('authenticated', 'public.oauth_callback_receipts', 'select'),
  'authenticated cannot read receipts');
select ok(has_table_privilege('service_role', 'public.oauth_callback_receipts', 'select'),
  'service role can read receipts');

-- Keep the initial reservation in this test transaction. pgTAP's lives_ok()
-- intentionally rolls its assertion work back, which would otherwise remove
-- this row before the competing callback/replay assertions below.
insert into public.oauth_callback_receipts
  (flow_id, auth_flow, state, locale, audience, expires_at)
values
  ('a0000000000000000000000000000001', 'oauth', 'processing', 'tr',
   'candidate', pg_catalog.now() + interval '30 minutes');

-- Simulate the concurrent/replayed callback. The primary key is the atomic
-- one-time reservation; a duplicate can observe, not replace, the original.
insert into public.oauth_callback_receipts
  (flow_id, auth_flow, state, locale, audience, expires_at)
values
  ('a0000000000000000000000000000001', 'oauth', 'processing', 'tr',
   'candidate', pg_catalog.now() + interval '30 minutes')
on conflict (flow_id) do nothing;

select is(
  (select count(*)::integer from public.oauth_callback_receipts
   where flow_id='a0000000000000000000000000000001'),
  1,
  'a replay cannot create a second reservation'
);
select is(
  (select state from public.oauth_callback_receipts
   where flow_id='a0000000000000000000000000000001'),
  'processing',
  'a replay cannot overwrite the original reservation'
);

insert into public.oauth_callback_receipts
  (flow_id, auth_flow, state, locale, audience, expires_at)
values
  ('a0000000000000000000000000000002', 'oauth', 'blocked', 'tr',
   'candidate', pg_catalog.now() + interval '30 minutes');

select is(
  (select state from public.oauth_callback_receipts
   where flow_id='a0000000000000000000000000000002'),
  'blocked',
  'an account-blocked callback outcome is persisted separately'
);

select * from finish();
rollback;
