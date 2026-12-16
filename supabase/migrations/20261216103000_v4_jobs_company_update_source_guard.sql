begin;

drop policy if exists jobs_company_update_editable on public.jobs;

create policy jobs_company_update_editable
  on public.jobs for update to authenticated
  using (
    publication_source = 'platform'
    and status in ('draft', 'rejected')
    and exists (
      select 1
      from public.profiles as p
      where p.id = (select auth.uid())
        and p.status = 'active'
    )
    and public.is_active_company_member(
      company_id,
      array['owner', 'recruiter']::public.company_role[]
    )
  )
  with check (
    publication_source = 'platform'
    and status in ('draft', 'rejected')
    and exists (
      select 1
      from public.profiles as p
      where p.id = (select auth.uid())
        and p.status = 'active'
    )
    and public.is_active_company_member(
      company_id,
      array['owner', 'recruiter']::public.company_role[]
    )
  );

commit;
