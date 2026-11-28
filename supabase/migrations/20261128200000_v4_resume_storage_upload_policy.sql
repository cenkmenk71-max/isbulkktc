begin;

-- Allow an authenticated candidate to upload a resume only under their own
-- user-id prefix in the private bucket. The registration action uploads through
-- the service role and re-verifies ownership before promoting the row to
-- `parsed`; this policy is the guard for any direct authenticated upload and
-- matches the `create_resume` path check (`storage_path` starts with
-- `auth.uid()::text || '/'`).
create policy "Candidates may insert resumes under their own prefix"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'private-resumes'
    and name like (auth.uid()::text || '/%')
  );

commit;
