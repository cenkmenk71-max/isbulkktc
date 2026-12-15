begin;

-- Table-privilege ratchet for the two client roles.
--
-- `function_privileges.test.sql` pins every function a client role may execute.
-- Tables had no equivalent guard: the negative assertions were per-table and
-- partial, so a future `grant select on public.audit_logs to anon` — the same
-- shape that once leaked the engagement mailing list at the function layer —
-- would ship unnoticed. Supabase's `pg_default_acl` grants every privilege on a
-- new `public` table to `anon` / `authenticated` / `service_role`, so a table is
-- only closed when a migration explicitly revokes it. This ratchet makes that
-- requirement enforceable.
--
-- The reachable set is computed from `has_table_privilege` OR
-- `has_any_column_privilege`, so a column-scoped grant counts too (the
-- `job_packages` read is column-level). Any table a client role can touch must
-- be on the reviewed list below; a new table is closed by default, and a new
-- grant fails CI until it is added here deliberately — the same contract the
-- function ratchet already enforces.

select plan(13);

select is(
  (
    select pg_catalog.array_agg(c.relname::text order by c.relname)
    from pg_catalog.pg_class as c
    join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and (
        has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('anon', c.oid, 'DELETE')
        or has_any_column_privilege('anon', c.oid, 'SELECT')
        or has_any_column_privilege('anon', c.oid, 'INSERT')
        or has_any_column_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'SELECT')
        or has_table_privilege('authenticated', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'DELETE')
        or has_any_column_privilege('authenticated', c.oid, 'SELECT')
        or has_any_column_privilege('authenticated', c.oid, 'INSERT')
        or has_any_column_privilege('authenticated', c.oid, 'UPDATE')
      )
  ),
  array[
    'applications',
    'candidate_profiles',
    'companies',
    'company_directory_overrides',
    'company_members',
    'company_profile_submissions',
    'conversation_members',
    'conversations',
    'credit_accounts',
    'credit_ledger_entries',
    'job_match_notifications',
    'job_packages',
    'jobs',
    'messages',
    'notifications',
    'orders',
    'payment_confirmations',
    'payment_submissions',
    'profiles',
    'resume_versions',
    'resumes',
    'saved_jobs',
    'support_messages',
    'support_threads',
    'talent_pool_entries',
    case
      when pg_catalog.to_regclass('public.user_account_types') is not null
        then 'user_account_types'
      else null
    end,
    'user_roles'
  ]::text[],
  'only reviewed tables are reachable by anon/authenticated'
);

-- Named guards for the sensitive classes, so a failure says which one leaked
-- rather than only "the set changed". Each lists tables that must be fully
-- closed to both client roles (no SELECT/INSERT/UPDATE/DELETE).

select ok(
  not has_table_privilege('anon', 'public.audit_logs', 'SELECT')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'SELECT')
  and not has_table_privilege('anon', 'public.application_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.application_events', 'SELECT')
  and not has_table_privilege('anon', 'public.application_contact_shares', 'SELECT')
  and not has_table_privilege('authenticated', 'public.application_contact_shares', 'SELECT'),
  'audit, event and contact-share tables stay closed to clients'
);

select ok(
  not has_table_privilege('anon', 'public.push_subscriptions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'INSERT')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'DELETE')
  and not has_table_privilege('anon', 'public.push_notification_preferences', 'SELECT')
  and not has_table_privilege('authenticated', 'public.push_notification_preferences', 'SELECT'),
  'push credentials and preferences stay behind their RPCs'
);

select ok(
  not has_table_privilege('anon', 'public.job_match_email_outbox', 'SELECT')
  and not has_table_privilege('authenticated', 'public.job_match_email_outbox', 'SELECT'),
  'job match email outbox stays closed to clients'
);

select ok(
  not has_table_privilege('anon', 'public.notification_email_outbox', 'SELECT')
  and not has_table_privilege('authenticated', 'public.notification_email_outbox', 'SELECT')
  and not has_table_privilege('anon', 'public.job_source_imports', 'SELECT')
  and not has_table_privilege('authenticated', 'public.job_source_imports', 'SELECT')
  and not has_table_privilege('anon', 'public.job_source_snapshots', 'SELECT')
  and not has_table_privilege('authenticated', 'public.job_source_snapshots', 'SELECT')
  and not has_table_privilege('anon', 'public._applied_migrations', 'SELECT')
  and not has_table_privilege('authenticated', 'public._applied_migrations', 'SELECT')
  and not has_table_privilege('anon', 'public.anon_write_throttle', 'SELECT')
  and not has_table_privilege('authenticated', 'public.anon_write_throttle', 'SELECT'),
  'worker, provenance and ledger tables stay closed to clients'
);

select ok(
  not has_table_privilege('anon', 'public.sales_leads', 'SELECT')
  and not has_table_privilege('authenticated', 'public.sales_leads', 'SELECT')
  and not has_table_privilege('anon', 'public.sales_leads', 'INSERT')
  and not has_table_privilege('anon', 'public.feedback_submissions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.feedback_submissions', 'SELECT')
  and not has_table_privilege('anon', 'public.email_engagement_optouts', 'SELECT')
  and not has_table_privilege('authenticated', 'public.email_engagement_optouts', 'INSERT'),
  'visitor submissions and the opt-out list stay service-role-only'
);

select ok(
  not has_table_privilege('anon', 'public.company_job_package_assignments', 'SELECT')
  and not has_table_privilege('authenticated', 'public.company_job_package_assignments', 'SELECT')
  and not has_table_privilege('anon', 'public.directory_companies', 'INSERT')
  and not has_table_privilege('authenticated', 'public.directory_companies', 'INSERT')
  and not has_table_privilege('anon', 'public.directory_locations', 'INSERT')
  and not has_table_privilege('authenticated', 'public.directory_locations', 'INSERT')
  and not has_table_privilege('anon', 'public.faq_entries', 'INSERT')
  and not has_table_privilege('authenticated', 'public.faq_entries', 'INSERT')
  and not has_table_privilege('anon', 'public.site_content', 'INSERT')
  and not has_table_privilege('authenticated', 'public.site_content', 'INSERT')
  and not has_table_privilege('anon', 'public.listing_plans', 'INSERT')
  and not has_table_privilege('authenticated', 'public.listing_plans', 'INSERT'),
  'package-assignment, directory and managed-content tables stay admin-only'
);

select ok(
  not has_table_privilege('anon', 'public.payment_instruction_versions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.payment_instruction_versions', 'SELECT')
  and not has_table_privilege('anon', 'public.payment_reconciliations', 'SELECT')
  and not has_table_privilege('authenticated', 'public.payment_reconciliations', 'SELECT')
  and not has_table_privilege('anon', 'public.integration_sync_runs', 'SELECT')
  and not has_table_privilege('authenticated', 'public.integration_sync_runs', 'SELECT')
  and not has_table_privilege('anon', 'public.outbox_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.outbox_events', 'SELECT'),
  'payment instructions, reconciliations, sync runs and outbox stay closed to clients'
);

select ok(
  not has_table_privilege('anon', 'public.job_match_email_outbox', 'SELECT')
  and not has_table_privilege('authenticated', 'public.job_match_email_outbox', 'SELECT')
  and not has_table_privilege('anon', 'public.job_match_email_outbox', 'INSERT')
  and not has_table_privilege('authenticated', 'public.job_match_email_outbox', 'INSERT')
  and not has_table_privilege('anon', 'public.job_match_email_outbox', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.job_match_email_outbox', 'UPDATE')
  and not has_table_privilege('anon', 'public.job_match_email_outbox', 'DELETE')
  and not has_table_privilege('authenticated', 'public.job_match_email_outbox', 'DELETE'),
  'job match email outbox stays service-role-only'
);

-- The reviewed positive surface: a visitor can read the public catalogue, and a
-- signed-in session can read its own rows. These are table-level grants, so the
-- check is exact; it fails if a needed grant is ever revoked by accident.
--
-- `public.jobs` is absent from the visitor check on purpose: anon reads jobs
-- through the SECURITY DEFINER RPCs `search_public_jobs` /
-- `search_public_job_previews` (their `execute` grant is pinned in
-- `function_privileges.test.sql`), and
-- `20261020195000_v4_public_job_preview_rpc.sql` revokes both the table- and the
-- column-level SELECT from anon. `authenticated` keeps the table read.
select ok(
  has_column_privilege('anon', 'public.companies', 'id', 'SELECT')
  and has_column_privilege('anon', 'public.companies', 'name', 'SELECT')
  and has_column_privilege('anon', 'public.companies', 'slug', 'SELECT')
  and not has_column_privilege('anon', 'public.companies', 'phone', 'SELECT')
  and not has_column_privilege('anon', 'public.companies', 'public_email', 'SELECT')
  and not has_column_privilege('anon', 'public.companies', 'address', 'SELECT')
  and not has_column_privilege('anon', 'public.companies', 'profile_description', 'SELECT')
  and has_column_privilege('anon', 'public.company_directory_overrides', 'directory_entry_id', 'SELECT')
  and has_column_privilege('anon', 'public.company_directory_overrides', 'company_name', 'SELECT')
  and not has_column_privilege('anon', 'public.company_directory_overrides', 'phone', 'SELECT')
  and not has_column_privilege('anon', 'public.company_directory_overrides', 'public_email', 'SELECT')
  and not has_column_privilege('anon', 'public.company_directory_overrides', 'address', 'SELECT')
  and not has_column_privilege('anon', 'public.company_directory_overrides', 'profile_description', 'SELECT'),
  'anonymous visitors can read public company-directory fields but not member contact columns'
);

select ok(
  has_table_privilege('authenticated', 'public.profiles', 'SELECT')
  and not has_column_privilege('authenticated', 'public.profiles', 'account_audience', 'UPDATE')
  and has_table_privilege('authenticated', 'public.applications', 'SELECT')
  and has_table_privilege('authenticated', 'public.jobs', 'SELECT'),
  'signed-in sessions can read their profile but cannot forge the persisted account mode'
);

select ok(
  case
    when pg_catalog.to_regclass('public.user_account_types') is null then true
    else
      (select c.relrowsecurity
       from pg_catalog.pg_class as c
       where c.oid = 'public.user_account_types'::regclass)
      and has_table_privilege('authenticated', 'public.user_account_types', 'SELECT')
      and not has_table_privilege('anon', 'public.user_account_types', 'SELECT')
      and not has_table_privilege('authenticated', 'public.user_account_types', 'INSERT')
      and not has_table_privilege('authenticated', 'public.user_account_types', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.user_account_types', 'DELETE')
      and exists (
        select 1 from pg_catalog.pg_policy as p
        where p.polrelid = 'public.user_account_types'::regclass
          and p.polname = 'user_account_types_read_own'
          and p.polcmd = 'r'
          and pg_catalog.pg_get_expr(p.polqual, p.polrelid) like '%auth.uid%'
      )
  end,
  'optional workspace-entitlement table is read-only to members and row-scoped'
);

-- The live-support read is a member-only table grant, scoped by RLS to the
-- member's own thread; `anon` never reads it and no client role may write it
-- (every write goes through `submit_support_message` / `admin_reply_support_thread`).
select ok(
  not has_table_privilege('anon', 'public.support_threads', 'SELECT')
  and not has_table_privilege('anon', 'public.support_messages', 'SELECT')
  and not has_table_privilege('anon', 'public.support_threads', 'INSERT')
  and not has_table_privilege('authenticated', 'public.support_threads', 'INSERT')
  and not has_table_privilege('authenticated', 'public.support_messages', 'INSERT')
  and has_table_privilege('authenticated', 'public.support_threads', 'SELECT')
  and has_table_privilege('authenticated', 'public.support_messages', 'SELECT'),
  'live-support tables are read-only to members and closed to anonymous writers'
);

select * from finish();

rollback;
