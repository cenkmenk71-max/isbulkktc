-- Keep the ten older imported listings out of current public job results.
-- Rows remain in public.jobs for administrative history; no records are deleted.
update public.jobs
set status = 'expired',
    updated_at = now()
where id in (
  '60000000-0000-6002-8000-000000000001',
  '60000000-0000-6002-8000-000000000002',
  '50000000-0000-5002-8000-000000000001',
  '50000000-0000-5002-8000-000000000002',
  '50000000-0000-5002-8000-000000000003',
  '50000000-0000-5002-8000-000000000004',
  '50000000-0000-5002-8000-000000000005',
  '50000000-0000-5002-8000-000000000006',
  '9fd4eac6-daec-4959-8759-d53cb898cd08',
  'ab07d155-aa36-429f-80c5-bd9f29bdbc97'
)
and status = 'published';
