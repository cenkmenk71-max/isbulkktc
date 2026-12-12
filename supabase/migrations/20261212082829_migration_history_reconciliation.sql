-- Record the previously verified production migrations whose schema changes
-- were already present before their ledger entries were reconciled.
-- This is equivalent to `supabase migration repair --status applied` for the
-- listed versions; it intentionally changes migration history only.
begin;

insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261129100000', 'v4_resume_title_and_order'),
  ('20261130120000', 'v4_p1_storage_and_admin_hardening'),
  ('20261130130000', 'v4_platform_role_assignment_rpc'),
  ('20261202184554', 'v4_resume_storage_drop_prefix_policy'),
  ('20261208101910', 'v4_resume_uploadable_application'),
  ('20261208111353', 'v4_resume_management_rpc_server_only'),
  ('20261211213000', 'v4_align_seven_locale_persistence')
on conflict (version) do nothing;

commit;
