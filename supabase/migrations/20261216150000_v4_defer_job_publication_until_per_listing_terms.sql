begin;

-- Keep approved jobs unpublished until the employer can purchase a per-listing
-- duration (1/7/30 days) with an immutable price snapshot. The application UI
-- and Server Action have been removed, but this SECURITY DEFINER RPC would
-- otherwise remain directly callable through PostgREST by any authenticated
-- company member who has an approved job and an active package assignment.
revoke all on function public.publish_approved_job(uuid)
  from public, anon, authenticated, service_role;

comment on function public.publish_approved_job(uuid) is
  'Execution is intentionally revoked until per-job duration and price snapshots are implemented, validated and atomically enforced. Do not re-grant client execution to this legacy package-duration RPC.';

commit;
-- Rollout is intentionally separate from application deployment: verify the production backup,
-- migration ledger and approval runbook before applying this migration to the live database.
