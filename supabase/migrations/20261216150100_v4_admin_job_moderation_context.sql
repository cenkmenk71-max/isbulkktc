begin;

-- A platform administrator can inspect only the minimal creator and company
-- verification context needed by the private moderation queue. Direct profile
-- reads remain restricted by RLS; no email address or other profile data is
-- returned by this RPC.
create or replace function public.admin_get_job_moderation_context(
  _job_ids uuid[]
)
returns table (
  job_id uuid,
  creator_display_name text,
  company_verification_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_assurance_level text := (select auth.jwt() ->> 'aal');
begin
  if v_actor is null
     or coalesce(v_assurance_level, '') <> 'aal2'
     or not exists (
       select 1
       from public.profiles as actor_profile
       where actor_profile.id = v_actor
         and actor_profile.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _job_ids is null
     or pg_catalog.cardinality(_job_ids) > 50
     or pg_catalog.array_position(_job_ids, null) is not null then
    raise exception 'The moderation context request is invalid.'
      using errcode = '22023';
  end if;

  return query
  select
    job_row.id,
    creator_profile.display_name,
    company_row.verification_status::text
  from public.jobs as job_row
  join public.companies as company_row
    on company_row.id = job_row.company_id
  left join public.profiles as creator_profile
    on creator_profile.id = job_row.created_by
  where job_row.id = any(_job_ids)
    and job_row.status = 'pending_review'
    and job_row.publication_source = 'platform';
end;
$$;

revoke all on function public.admin_get_job_moderation_context(uuid[])
  from public, anon, authenticated;
grant execute on function public.admin_get_job_moderation_context(uuid[])
  to authenticated;

commit;
