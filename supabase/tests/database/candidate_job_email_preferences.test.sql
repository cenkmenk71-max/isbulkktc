begin;

-- Candidate job-announcement preferences are a separate, explicit opt-in.
-- Neither browser roles nor employer workspaces can read the stored consent or
-- enumerate the campaign recipients. Only the server worker can list recipients.
select plan(24);

select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.candidate_job_email_preferences'::regclass),
  'candidate email preferences have row-level security enabled'
);

select ok(
  (select relforcerowsecurity from pg_catalog.pg_class where oid = 'public.candidate_job_email_preferences'::regclass),
  'candidate email preferences force row-level security'
);

select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.candidate_job_email_consent_events'::regclass),
  'candidate email consent events have row-level security enabled'
);

select ok(
  (select relforcerowsecurity from pg_catalog.pg_class where oid = 'public.candidate_job_email_consent_events'::regclass),
  'candidate email consent events force row-level security'
);

select ok(
  not has_table_privilege('anon', 'public.candidate_job_email_preferences', 'SELECT'),
  'anonymous clients cannot read candidate email preferences'
);

select ok(
  not has_table_privilege('authenticated', 'public.candidate_job_email_preferences', 'SELECT'),
  'signed-in clients cannot read candidate email preferences directly'
);

select ok(
  not has_table_privilege('anon', 'public.candidate_job_email_preferences', 'INSERT,UPDATE,DELETE'),
  'anonymous clients cannot change candidate email preferences directly'
);

select ok(
  not has_table_privilege('authenticated', 'public.candidate_job_email_preferences', 'INSERT,UPDATE,DELETE'),
  'signed-in clients must use the owner-bound preference RPC'
);

select ok(
  not has_table_privilege('anon', 'public.candidate_job_email_consent_events', 'SELECT'),
  'anonymous clients cannot read consent history'
);

select ok(
  not has_table_privilege('authenticated', 'public.candidate_job_email_consent_events', 'SELECT'),
  'signed-in clients cannot read consent history directly'
);

select ok(
  not has_function_privilege('anon', 'public.get_my_candidate_job_email_preference()', 'EXECUTE'),
  'anonymous clients cannot read candidate email preferences through the RPC'
);

select ok(
  has_function_privilege('authenticated', 'public.get_my_candidate_job_email_preference()', 'EXECUTE'),
  'signed-in candidate workspaces can read their own email preference'
);

select ok(
  not has_function_privilege('anon', 'public.set_my_candidate_job_email_preference(boolean)', 'EXECUTE'),
  'anonymous clients cannot change candidate email preferences'
);

select ok(
  has_function_privilege('authenticated', 'public.set_my_candidate_job_email_preference(boolean)', 'EXECUTE'),
  'signed-in candidate workspaces can explicitly set their own email preference'
);

select ok(
  not has_function_privilege('anon', 'public.list_candidate_job_announcement_recipients(uuid, integer)', 'EXECUTE'),
  'anonymous clients cannot enumerate job-announcement recipients'
);

select ok(
  not has_function_privilege('authenticated', 'public.list_candidate_job_announcement_recipients(uuid, integer)', 'EXECUTE'),
  'signed-in clients cannot enumerate job-announcement recipients'
);

select ok(
  has_function_privilege('service_role', 'public.list_candidate_job_announcement_recipients(uuid, integer)', 'EXECUTE'),
  'the server mail worker can list explicitly opted-in candidate recipients'
);

select ok(
  position(
    'p.account_audience = ''candidate'''
    in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)
  ) > 0
  and position(
    'join public.candidate_profiles cp'
    in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)
  ) > 0,
  'recipient selection requires the active candidate workspace and candidate profile'
);

select ok(
  position('job_email_consent boolean' in pg_get_function_result(
    'public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure
  )) > 0
  and position('job_email_consent_at timestamp with time zone' in pg_get_function_result(
    'public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure
  )) > 0,
  'recipient RPC labels candidate job-email opt-in separately from promotional marketing consent'
);

select ok(
  position(
    'not exists ('
    in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)
  ) > 0
  and position(
    'public.company_members cm'
    in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)
  ) > 0
  and position(
    'cm.status = ''active'''
    in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)
  ) > 0,
  'active employer memberships are excluded from the recipient query'
);

select ok(
  position('pref.enabled is true' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0
  and position('pref.consent_at is not null' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0
  and position('pref.consent_version is not null' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0
  and position('pref.withdrawn_at is null' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0,
  'recipient selection requires current affirmative, versioned, non-withdrawn consent'
);

select ok(
  position('public.email_engagement_optouts' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0,
  'global email opt-outs remain suppressed'
);

select ok(
  position('u.email_confirmed_at is not null' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0
  and position('u.deleted_at is null' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0
  and position('p.status = ''active''' in pg_get_functiondef('public.list_candidate_job_announcement_recipients(uuid, integer)'::regprocedure)) > 0,
  'recipient selection requires an active profile and confirmed, non-deleted user'
);

select ok(
  has_table_privilege('service_role', 'public.candidate_job_email_preferences', 'SELECT')
  and has_table_privilege('service_role', 'public.candidate_job_email_consent_events', 'SELECT'),
  'the server role can reconcile preference and consent-event records'
);

select * from finish();

rollback;
