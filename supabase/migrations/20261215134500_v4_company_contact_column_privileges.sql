begin;

-- Keep verified company names and non-contact profile metadata readable to
-- every active signed-in account. Contacts are not part of this table API.
revoke select on table public.companies from authenticated;
revoke select (phone, public_email, address)
  on table public.companies from authenticated, public;
grant select (
  id, name, slug, verification_status, profile_description, categories,
  website, municipality, directory_entry_id, directory_location_index,
  source_profile_url, logo_url, created_at, updated_at
) on table public.companies to authenticated;

-- The employer directory follows the same split: public directory metadata is
-- readable to active accounts, while contact columns are only obtained through
-- the candidate-gated server projection or the verified employer workspace.
revoke select on table public.company_directory_overrides from authenticated;
revoke select (phone, public_email, address)
  on table public.company_directory_overrides from authenticated, public;
grant select (
  directory_entry_id, directory_location_index, company_name,
  profile_description, categories, website, municipality, updated_at
) on table public.company_directory_overrides to authenticated;

-- Table RLS remains a row-level public-directory gate. Private contact
-- attributes are separately restricted by column privileges above.
drop policy if exists companies_read_verified_active on public.companies;
create policy companies_read_verified_active
  on public.companies for select to authenticated
  using (
    verification_status = 'verified'
    and exists (
      select 1
      from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

drop policy if exists company_directory_overrides_read_active
  on public.company_directory_overrides;
create policy company_directory_overrides_read_active
  on public.company_directory_overrides
  for select to authenticated
  using (
    exists (
      select 1
      from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

commit;
