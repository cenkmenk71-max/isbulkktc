-- Drop the stale "Candidates may insert resumes under their own prefix" policy
-- from storage.objects. This policy is no longer needed because upload
-- authorization is enforced entirely at the application/DAL layer via the
-- secure server-side upload action (see src/features/candidates/actions.ts),
-- which validates ownership, file type, size, and signature before issuing a
-- service-role upload. Although the policy is limited to the caller's own UID
-- prefix, it lets authenticated clients bypass the action's PDF validation,
-- size limit, and resume registration flow.
--
-- This migration is forward-only and idempotent: it uses DROP POLICY IF EXISTS
-- so it can be safely re-applied. It does not create a replacement policy,
-- does not modify storage.buckets or storage.objects rows, and leaves all
-- other buckets and policies untouched.

drop policy if exists "Candidates may insert resumes under their own prefix"
  on storage.objects;
