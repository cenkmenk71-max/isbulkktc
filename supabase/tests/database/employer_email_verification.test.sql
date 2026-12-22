begin;

select plan(7);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.submit_job_for_review(uuid)'::pg_catalog.regprocedure), 'email_confirmed_at is not null') > 0,
  'normal employer review requires a confirmed authentication email'
);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.publish_approved_job(uuid)'::pg_catalog.regprocedure), 'email_confirmed_at is not null') > 0,
  'normal employer publication requires a confirmed authentication email'
);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure), 'email_confirmed_at') = 0,
  'administrator manual publication does not require the administrator email confirmation gate'
);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.admin_bulk_create_jobs(jsonb)'::pg_catalog.regprocedure), 'email_confirmed_at') = 0,
  'administrator manual listing creation does not require the administrator email confirmation gate'
);


select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.admin_update_job_application_contact(uuid,text,text,boolean)'::pg_catalog.regprocedure), 'public.is_whatsapp_application_delivery_enabled()') > 0,
  'admin recipient configuration rejects WhatsApp destinations while the Meta channel is disabled'
);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.admin_publish_approved_job(uuid)'::pg_catalog.regprocedure), 'public.is_public_whatsapp_handoff_phone_valid') > 0,
  'admin publication accepts a valid public phone without enabling the paid WhatsApp provider'
);

select ok(
  pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.apply_to_job(uuid,text,boolean,uuid,boolean)'::pg_catalog.regprocedure), 'public.is_whatsapp_application_delivery_enabled()') > 0,
  'candidate applications cannot submit to WhatsApp-only listings while the channel is disabled'
);

select * from finish();
rollback;
