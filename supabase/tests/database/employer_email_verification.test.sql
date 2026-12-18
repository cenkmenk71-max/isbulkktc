begin;

select plan(7);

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


select like(
  pg_catalog.pg_get_functiondef('public.admin_update_job_application_contact(uuid,text,text,boolean)'::pg_catalog.regprocedure),
  '%public.is_whatsapp_application_delivery_enabled()%',
  'admin recipient configuration rejects WhatsApp destinations while the Meta channel is disabled'
);

select like(
  pg_catalog.pg_get_functiondef('public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure),
  '%public.is_whatsapp_application_delivery_enabled()%',
  'admin publication requires an enabled WhatsApp channel for phone-only delivery'
);

select like(
  pg_catalog.pg_get_functiondef('public.apply_to_job(uuid,text,boolean,uuid,boolean)'::pg_catalog.regprocedure),
  '%public.is_whatsapp_application_delivery_enabled()%',
  'candidate applications cannot submit to WhatsApp-only listings while the channel is disabled'
);

select * from finish();
rollback;
