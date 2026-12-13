begin;

select plan(38);

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_prospects'::regclass), 'prospects force RLS');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_prospect_sources'::regclass), 'sources force RLS');

select ok(
  exists(select 1 from information_schema.columns
   where table_schema='public' and table_name='outreach_prospect_sources' and column_name='source_url'),
  'source URLs are stored separately from human-readable labels'
);
select ok(
  exists(select 1 from pg_constraint
   where conrelid='public.outreach_prospect_sources'::regclass and conname='outreach_source_url_https'),
  'source URLs are bounded HTTPS URLs without credentials or whitespace'
);
select ok(
  exists(select 1 from pg_constraint
   where conrelid='public.outreach_prospect_sources'::regclass and conname='outreach_public_source_url_required'),
  'public posts and official sites require a canonical source URL'
);
select ok(
  exists(select 1 from pg_constraint
   where conrelid='public.outreach_prospect_sources'::regclass and conname='outreach_consent_evidence_private_url'),
  'private consent evidence cannot expose a public source URL'
);
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_prospect_contacts'::regclass), 'contacts force RLS');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_prospect_job_needs'::regclass), 'job needs force RLS');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_contact_permissions'::regclass), 'permissions force RLS');

select ok(not has_table_privilege('anon','public.outreach_prospects','SELECT'), 'anon cannot read prospects');
select ok(not has_table_privilege('anon','public.outreach_prospect_sources','SELECT'), 'anon cannot read sources');
select ok(not has_table_privilege('anon','public.outreach_prospect_contacts','SELECT'), 'anon cannot read contacts');
select ok(has_table_privilege('authenticated','public.outreach_prospects','SELECT'), 'authenticated role has table select; RLS gates rows');

select is(
  (select count(*)::integer from pg_policies
   where schemaname='public'
     and tablename in ('outreach_prospects','outreach_prospect_sources','outreach_prospect_contacts','outreach_prospect_job_needs','outreach_contact_permissions')
     and policyname like '%_platform_admin_all'),
  5,
  'all CRM tables have explicit administrator policies'
);

select is(
  (select count(*)::integer from pg_policies
   where schemaname='public'
     and tablename in ('outreach_prospects','outreach_prospect_sources','outreach_prospect_contacts','outreach_prospect_job_needs','outreach_contact_permissions')
     and coalesce(qual,'') like '%aal2%'
     and coalesce(with_check,'') like '%aal2%'),
  5,
  'all CRM administrator policies require AAL2 for reads and writes'
);



select ok(
  pg_get_functiondef('public.validate_outreach_consent_review()'::regprocedure) like '%new.reviewed_at := statement_timestamp()%',
  'review timestamps are assigned by the database'
);

select ok(
  pg_get_functiondef('public.validate_outreach_consent_review()'::regprocedure) like '%new.consented_at > statement_timestamp()%',
  'a reviewer cannot attest to a future consent timestamp'
);

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%decision = ''rejected''%',
  'a rejected evidence snapshot cannot later be approved'
);

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%new.withdrawn_at := statement_timestamp()%',
  'newly inserted withdrawn records receive a database timestamp'
);

select ok(
  exists(select 1 from pg_constraint
   where conrelid='public.outreach_contact_permissions'::regclass
     and conname='outreach_permission_contact_channel_unique'
     and contype='u')
  and not exists(select 1 from pg_constraint
   where conrelid='public.outreach_contact_permissions'::regclass
     and conname='outreach_contact_permissions_contact_id_key'),
  'permission records are unique per contact and channel, not per contact'
);

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%contact_kind = ''email''%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%contact_kind = ''phone''%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%new.channel not in%'
  and pg_get_triggerdef((select oid from pg_trigger
    where tgrelid='public.outreach_contact_permissions'::regclass
      and tgname='outreach_contact_permission_requires_manual_evidence')) like '%channel%',
  'permission channel must match its contact type and is guarded on update'
);

select ok(not has_column_privilege('authenticated','public.outreach_contact_permissions','withdrawn_at','UPDATE'),
  'clients cannot forge or rewrite the withdrawal timestamp');

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%old.permission_status%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%old.withdrawn_at%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%new.consented_at%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%pending_confirmation%',
  'withdrawn consent requires fresh evidence captured after the withdrawal'
);

select ok(
  pg_get_triggerdef((select oid from pg_trigger
    where tgrelid='public.outreach_contact_permissions'::regclass
      and tgname='outreach_contact_permission_requires_manual_evidence'))
    like '%withdrawn_at%',
  'withdrawal timestamp changes are guarded by the database trigger'
);

select ok(not has_table_privilege('authenticated','public.outreach_prospect_sources','UPDATE'), 'source evidence is append-only');
select ok(not has_column_privilege('authenticated','public.outreach_prospect_contacts','value_original','UPDATE'), 'original source values cannot be overwritten');
select ok(has_column_privilege('authenticated','public.outreach_prospect_contacts','verification_status','UPDATE'), 'verification status can be updated separately');

select is(
  (select count(*)::integer from information_schema.columns
   where table_schema='public' and table_name='outreach_contact_permissions'
     and column_name in ('consent_text','consent_capture_method','consent_actor_id','consent_proof_reference','consented_at')),
  5,
  'permission records contain verifiable affirmative-consent evidence fields'
);

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%aal2%'
  and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%consent_actor_id%',
  'database trigger validates AAL2 and the consent-capture actor'
);

select ok(
  exists(select 1 from pg_constraint
   where conrelid='public.outreach_contact_permissions'::regclass
     and conname='outreach_permission_confirmation_evidence'),
  'confirmed permission requires complete evidence at the table constraint layer'
);

select ok((select pg_get_constraintdef(oid) like '%consent_evidence%' from pg_constraint where conrelid='public.outreach_prospect_sources'::regclass and conname='outreach_prospect_sources_source_type_check'), 'consent evidence has a dedicated source type');

select ok(pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%consent_evidence%' and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%source_file_sha256%' and pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%consent_proof_reference%', 'permission confirmation requires a hash-matched evidence artifact, not a manual note');


select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid='public.outreach_consent_reviews'::regclass), 'consent reviews force RLS');

select ok(not has_table_privilege('anon','public.outreach_consent_reviews','SELECT'), 'anon cannot read consent reviews');

select ok(not has_table_privilege('authenticated','public.outreach_consent_reviews','UPDATE')
  and not has_table_privilege('authenticated','public.outreach_consent_reviews','DELETE'),
  'consent review history is append-only for authenticated clients');

select is(
  (select count(*)::integer from pg_policies
   where schemaname='public' and tablename='outreach_consent_reviews'
     and (coalesce(qual,'') || coalesce(with_check,'')) like '%aal2%'),
  2,
  'consent review read and insert policies both require AAL2'
);

select ok(
  pg_get_functiondef('public.validate_outreach_contact_permission_evidence()'::regprocedure) like '%outreach_consent_reviews%'
  and pg_get_functiondef('public.validate_outreach_consent_review()'::regprocedure) like '%reviewer_id%'
  and pg_get_functiondef('public.validate_outreach_consent_review()'::regprocedure) like '%aal2%',
  'permission confirmation requires a separate AAL2 reviewer attestation'
);

select is(
  (select count(*)::integer from information_schema.columns
   where table_schema='public' and table_name='outreach_consent_reviews'
     and column_name in ('channel','purpose','consent_text_version','consent_text','consent_capture_method','consented_at')),
  6,
  'review snapshots bind approval to the exact consent scope, wording, method and timestamp'
);

select * from finish();
rollback;
