// Migration: Drop storage upload policy "Candidates may insert resumes under their own prefix"
// This policy allowed any authenticated user to insert objects under any prefix,
// bypassing the application's authorization layer which validates ownership,
// file type, size, and signature before upload.
--
-- This migration is forward-only and idempotent: it uses DROP POLICY IF EXISTS
-- so it can be safely re-applied. It does not create a replacement policy,
// does not modify storage.buckets or storage.objects rows, and leaves all
-- other buckets and policies untouched.

drop policy if exists "Candidates may insert resumes under their own prefix" on storage.objects;