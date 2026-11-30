-- P1 hardening: admin_delete_company notification scope.
--
-- admin_delete_company: the existing cascading DELETE also wipes *all* notifications
-- of a company's members, including notifications unrelated to that company
-- (cross-tenant data deletion). Scope the deletes to notifications belonging to
-- applications/jobs owned by the company being deleted.
--
-- Storage bucket policies are intentionally NOT added here: per AGENTS.md,
-- "Do not add permissive Storage policies before ownership, scanning, access,
-- and retention controls are implemented."
--
-- Version: 20261130120000 (after last applied live migration 20261128200000).

begin;

-- ---------------------------------------------------------------------------
-- admin_delete_company: scope notification deletion to company-owned jobs
-- ---------------------------------------------------------------------------

create or replace function public.admin_delete_company(_company_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_company_name text;
begin
  if v_actor is null
     or not exists (
       select 1 from public.profiles as p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'Only a platform administrator can delete a company.' using errcode = '42501';
  end if;

  select name into v_company_name
  from public.companies
  where id = _company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = '22023';
  end if;

  delete from public.job_match_notifications where job_id in (select id from public.jobs where company_id = _company_id);
  delete from public.job_match_email_outbox where notification_id in (select id from public.job_match_notifications where job_id in (select id from public.jobs where company_id = _company_id));
  delete from public.application_events where application_id in (select id from public.applications where job_id in (select id from public.jobs where company_id = _company_id));
  delete from public.application_contact_shares where application_id in (select id from public.applications where job_id in (select id from public.jobs where company_id = _company_id));
  delete from public.notifications where user_id in (
    select p.id from public.profiles as p
    join public.company_members as cm on cm.user_id = p.id
    where cm.company_id = _company_id
  )
    and application_event_id in (
      select e.id from public.application_events as e
      join public.applications as a on a.id = e.application_id
      join public.jobs as j on j.id = a.job_id
      where j.company_id = _company_id
    );
  delete from public.notification_email_outbox where notification_id in (
    select n.id from public.notifications as n
    where n.user_id in (
      select p.id from public.profiles as p
      join public.company_members as cm on cm.user_id = p.id
      where cm.company_id = _company_id
    )
    and n.application_event_id in (
      select e.id from public.application_events as e
      join public.applications as a on a.id = e.application_id
      join public.jobs as j on j.id = a.job_id
      where j.company_id = _company_id
    )
  );
  delete from public.applications where job_id in (select id from public.jobs where company_id = _company_id);
  delete from public.jobs where company_id = _company_id;
  delete from public.company_members where company_id = _company_id;
  delete from public.company_profile_submissions where company_id = _company_id;
  delete from public.credit_ledger_entries where company_id = _company_id;
  delete from public.credit_accounts where company_id = _company_id;

  delete from public.companies where id = _company_id;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'company.deleted', 'company', _company_id,
    pg_catalog.jsonb_build_object(
      'company_name', v_company_name,
      'deleted_by', v_actor
    )
  );
end;
$$;

revoke all on function public.admin_delete_company(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_company(uuid) to authenticated;

commit;
