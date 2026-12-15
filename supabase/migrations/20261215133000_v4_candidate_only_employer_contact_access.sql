begin;

-- Authenticated SELECT is row-scoped by the policies below. It is necessary
-- for active candidates to read employer contacts and for active employer
-- members/admins to read only the company rows their own policies permit.
-- Anonymous callers retain their narrower, column-only public projection from
-- the preceding privacy migration.
grant select on table public.companies to authenticated;
grant select on table public.company_directory_overrides to authenticated;

-- Keep active platform administrators able to inspect approved directory
-- overrides without making those rows visible to ordinary employer accounts.
drop policy if exists company_directory_overrides_read_platform_admin
  on public.company_directory_overrides;
create policy company_directory_overrides_read_platform_admin
  on public.company_directory_overrides
  for select to authenticated
  using (
    public.has_platform_role('platform_admin')
    and exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

-- Only an active account with a persisted candidate profile may read all
-- verified-employer contact fields through the public directory/company APIs.
-- An employer account still reads its own company's row through
-- companies_read_active_member; platform admins keep their separate policy.
drop policy if exists companies_read_verified_active on public.companies;
create policy companies_read_verified_active
  on public.companies for select to authenticated
  using (
    verification_status = 'verified'
    and exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
    and exists (
      select 1 from public.candidate_profiles as candidate_profile
      where candidate_profile.user_id = (select auth.uid())
    )
  );

-- Directory overrides contain the same phone/e-mail/address columns. Keep
-- their full authenticated projection candidate-only as well.
drop policy if exists company_directory_overrides_read_active
  on public.company_directory_overrides;
create policy company_directory_overrides_read_active
  on public.company_directory_overrides
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
    and exists (
      select 1 from public.candidate_profiles as candidate_profile
      where candidate_profile.user_id = (select auth.uid())
    )
  );

-- The SECURITY DEFINER job-detail RPC must use the same candidate entitlement
-- as the table policies; a generic authenticated session is not sufficient.
create or replace function public.get_public_job_details(_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_has_active_candidate boolean := false;
  v_result jsonb;
begin
  select exists (
    select 1
    from public.profiles as actor_profile
    where actor_profile.id = v_actor_id
      and actor_profile.status = 'active'
  )
  and exists (
    select 1
    from public.candidate_profiles as candidate_profile
    where candidate_profile.user_id = v_actor_id
  )
  into v_has_active_candidate;
  if _slug is null
    or pg_catalog.char_length(_slug) not between 2 and 100
    or _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid public job slug.';
  end if;

  select pg_catalog.jsonb_build_object(
    'id', j.id,
    'company_id', j.company_id,
    'title', j.title,
    'slug', j.slug,
    'summary',
      case
        when v_has_active_candidate then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_has_active_candidate then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_has_active_candidate then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_has_active_candidate then j.responsibilities
        else public.redact_unregistered_job_contacts(j.responsibilities)
      end,
    'job_type', j.job_type,
    'workplace_mode', j.workplace_mode,
    'district', j.district,
    'published_at', j.published_at,
    'expires_at', j.expires_at,
    'modified_at',
      case
        when j.publication_source = 'platform' then j.updated_at
        else coalesce(
          source_import.source_updated_at,
          source_import.source_published_at,
          j.published_at
        )
      end,
    'publication_source', j.publication_source,
    'source_site', source_import.source,
    'source_listing_url',
      case
        when source_import.source = 'iskibris'
          and source_import.source_job_id ~ '^[0-9]{1,18}$'
          then 'https://www.iskibris.com/jobs/' || source_import.source_job_id
        when source_import.source = 'isbulkibris'
          and source_import.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then 'https://isbulkibris.com/jobs/' || source_import.source_job_id
        else null
      end,
    'company', pg_catalog.jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'slug', c.slug,
      'phone',
        case when v_has_active_candidate then c.phone else null end,
      'public_email',
        case when v_has_active_candidate then c.public_email else null end,
      'address',
        case when v_has_active_candidate then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_has_active_candidate then c.profile_description
            else public.redact_unregistered_job_contacts(c.profile_description)
          end,
          ''
        ),
      'categories', c.categories,
      'website', c.website,
      'municipality',
        case when v_has_active_candidate then c.municipality else null end,
      'source_profile_url',
        case
          when j.publication_source = 'source_site' then c.source_profile_url
          else null
        end,
      'logo_url', c.logo_url
    )
  )
  into v_result
  from public.jobs as j
  join public.companies as c on c.id = j.company_id
  left join public.job_source_imports as source_import
    on source_import.job_id = j.id
  where j.slug = _slug
    and j.status = 'published'
    and j.published_at <= pg_catalog.now()
    and j.expires_at > pg_catalog.now()
    and (
      (
        j.publication_source = 'platform'
        and c.verification_status = 'verified'
      )
      or (
        j.publication_source = 'source_site'
        and public.is_public_source_job(j.id)
      )
    );

  return v_result;
end;
$$;


revoke all on function public.get_public_job_details(text)
  from public, anon, authenticated;
grant execute on function public.get_public_job_details(text)
  to anon, authenticated;

commit;
