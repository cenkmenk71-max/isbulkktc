begin;

create table public.oauth_callback_receipts (
  flow_id text primary key check (flow_id ~ '^[0-9a-f]{32}$'),
  auth_flow text not null check (auth_flow in ('oauth', 'email', 'reset')),
  state text not null check (state in ('processing', 'completed', 'failed')),
  locale text not null check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he')),
  audience text not null check (audience in ('candidate', 'employer')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null
);

create index oauth_callback_receipts_expires_at_idx
  on public.oauth_callback_receipts (expires_at);

alter table public.oauth_callback_receipts enable row level security;

revoke all on table public.oauth_callback_receipts
  from public, anon, authenticated;

grant select, insert, update, delete on table public.oauth_callback_receipts
  to service_role;

comment on table public.oauth_callback_receipts is
  'Short-lived, service-role-only idempotency locks for Supabase PKCE callbacks. Contains no codes, verifiers, sessions, tokens, or user identifiers.';

notify pgrst, 'reload schema';

commit;
