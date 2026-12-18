begin;

select plan(4);

select like(
  pg_catalog.pg_get_functiondef('public.submit_job_for_review(uuid)'::pg_catalog.regprocedure),
  '%email_confirmed_at is not null%',
  'normal employer review requires a confirmed authentication email'
);

select like(
  pg_catalog.pg_get_functiondef('public.publish_approved_job(uuid)'::pg_catalog.regprocedure),
  '%email_confirmed_at is not null%',
  'normal employer publication requires a confirmed authentication email'
);

select unlike(
  pg_catalog.pg_get_functiondef('public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure),
  '%email_confirmed_at%',
  'administrator manual publication does not require the administrator email confirmation gate'
);

select unlike(
  pg_catalog.pg_get_functiondef('public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure),
  '%email_confirmed_at%',
  'administrator manual listing creation does not require the administrator email confirmation gate'
);

select * from finish();
rollback;
