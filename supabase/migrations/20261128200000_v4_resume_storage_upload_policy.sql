begin;

-- storage.objects uses Supabase's own storage policy system, not Postgres RLS,
-- so no policy can be declared here. The registration action uploads through
-- `createSupabaseServiceClient()` (service_role), which bypasses every storage
-- check, so no authenticated-prefix policy is needed. Keep only a defensive
-- drop so a stale policy from any earlier attempt cannot linger.
drop policy if exists "Candidates may insert resumes under their own prefix"
  on storage.objects;

commit;
