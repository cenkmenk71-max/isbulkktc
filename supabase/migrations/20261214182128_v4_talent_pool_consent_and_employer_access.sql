begin;

-- A profile is private by default. Only its owner may publish it through the
-- consent RPC below; administrators retain their AAL2-governed read path.
alter table public.candidate_profiles
  add column if not exists talent_pool_consent_at timestamptz,
  add column if not exists talent_pool_consent_version text,
  add column if not exists talent_pool_consent_withdrawn_at timestamptz;

-- Older public rows without versioned affirmative consent are made private.
update public.candidate_profiles
set visibility = 'private'
where visibility = 'public'
  and (
    talent_pool_consent_at is null
    or talent_pool_consent_version is null
    or talent_pool_consent_withdrawn_at is not null
  );

alter table public.candidate_profiles
  drop constraint if exists candidate_profiles_public_requires_consent;

alter table public.candidate_profiles
  add constraint candidate_profiles_public_requires_consent
  check (
    visibility <> 'public'
    or (
      talent_pool_consent_at is not null
      and talent_pool_consent_version is not null
      and talent_pool_consent_withdrawn_at is null
    )
  );

alter table public.talent_pool_entries
  add column if not exists consent_confirmed_at timestamptz,
  add column if not exists consent_confirmed_by uuid,
  add column if not exists consent_confirmed_version text;

-- Records imported before consent evidence existed must not be exposed merely
-- because an old payload defaulted is_searchable to true.
update public.talent_pool_entries
set is_searchable = false
where is_searchable = true
  and (
    consent_confirmed_at is null
    or consent_confirmed_by is null
    or consent_confirmed_version is null
  );

alter table public.talent_pool_entries
  alter column is_searchable set default false;

-- Admin pages can read consent evidence only through the existing
-- talent_pool_entries_read_admin policy, which requires an active AAL2 admin.
grant select (consent_confirmed_at, consent_confirmed_by, consent_confirmed_version)
  on public.talent_pool_entries to authenticated;

alter table public.talent_pool_entries
  drop constraint if exists talent_pool_entries_searchable_requires_consent;

alter table public.talent_pool_entries
  add constraint talent_pool_entries_searchable_requires_consent
  check (
    not is_searchable
    or (
      consent_confirmed_at is not null
      and consent_confirmed_by is not null
      and consent_confirmed_version is not null
    )
  );

-- Replace the broad public-row SELECT policy with a single owner/admin policy.
-- Employers must use the package-gated RPC and never read candidate_profiles
-- directly, where private contact and compensation fields also exist.
drop policy if exists candidate_profiles_read_public on public.candidate_profiles;
drop policy if exists candidate_profiles_read_own on public.candidate_profiles;
drop policy if exists candidate_profiles_read_owner_or_admin on public.candidate_profiles;

create policy candidate_profiles_read_owner_or_admin
  on public.candidate_profiles
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or public.has_platform_role('platform_admin')
  );

-- Keep imported records and public member profiles efficient as the pool grows.
create index if not exists candidate_profiles_public_consent_updated_idx
  on public.candidate_profiles (updated_at desc, user_id)
  where visibility = 'public' and talent_pool_consent_at is not null;

create index if not exists talent_pool_entries_searchable_updated_idx
  on public.talent_pool_entries (updated_at desc, id)
  where is_searchable = true
    and consent_confirmed_at is not null
    and consent_confirmed_by is not null;

create index if not exists candidate_profiles_public_skills_gin_idx
  on public.candidate_profiles using gin (skills)
  where visibility = 'public' and talent_pool_consent_at is not null;

create index if not exists talent_pool_entries_searchable_skills_gin_idx
  on public.talent_pool_entries using gin (skills)
  where is_searchable = true and consent_confirmed_at is not null;

-- Candidate-controlled consent. The client cannot update visibility directly;
-- the database records the consent time/version and an audit event atomically.
create or replace function public.set_candidate_talent_pool_visibility(
  _visible boolean,
  _consent_confirmed boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_status text;
  v_visibility text;
  v_consent_version constant text := 'talent-pool-v1-2026-12-14';
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select p.status
  into v_status
  from public.profiles as p
  where p.id = v_actor;

  if not found or v_status <> 'active' then
    raise exception 'An active candidate account is required.' using errcode = '42501';
  end if;

  select cp.visibility
  into v_visibility
  from public.candidate_profiles as cp
  where cp.user_id = v_actor
  for update;

  if not found then
    raise exception 'Save your candidate profile before publishing it.' using errcode = '22023';
  end if;

  if _visible is null then
    raise exception 'A visibility choice is required.' using errcode = '22023';
  end if;

  if _visible and not coalesce(_consent_confirmed, false) then
    raise exception 'Explicit candidate consent is required before publication.' using errcode = '42501';
  end if;

  if _visible then
    if not exists (
      select 1
      from public.candidate_profiles as cp
      where cp.user_id = v_actor
        and nullif(pg_catalog.btrim(cp.headline), '') is not null
        and nullif(pg_catalog.btrim(cp.location), '') is not null
        and (
          pg_catalog.cardinality(cp.skills) > 0
          or cp.experience <> '[]'::jsonb
          or cp.education <> '[]'::jsonb
          or nullif(pg_catalog.btrim(coalesce(cp.summary, '')), '') is not null
        )
    ) then
      raise exception 'Add a headline, district and at least one professional detail before publishing.' using errcode = '22023';
    end if;

    update public.candidate_profiles
    set visibility = 'public',
        talent_pool_consent_at = pg_catalog.now(),
        talent_pool_consent_version = v_consent_version,
        talent_pool_consent_withdrawn_at = null
    where user_id = v_actor
      and (
        visibility <> 'public'
        or talent_pool_consent_at is null
        or talent_pool_consent_version is null
        or talent_pool_consent_withdrawn_at is not null
      );

    if found then
      insert into public.audit_logs (
        actor_id, action, resource_type, resource_id, metadata_redacted
      ) values (
        v_actor,
        'candidate.talent_pool.consent_granted',
        'candidate_profile',
        v_actor,
        pg_catalog.jsonb_build_object(
          'consent_version', v_consent_version,
          'visibility', 'public'
        )
      );
    end if;
    return 'public';
  end if;

  update public.candidate_profiles
  set visibility = 'private',
      talent_pool_consent_withdrawn_at = pg_catalog.now()
  where user_id = v_actor
    and (
      visibility <> 'private'
      or (
        talent_pool_consent_at is not null
        and talent_pool_consent_withdrawn_at is null
      )
    );

  if found then
    insert into public.audit_logs (
      actor_id, action, resource_type, resource_id, metadata_redacted
    ) values (
      v_actor,
      'candidate.talent_pool.consent_withdrawn',
      'candidate_profile',
      v_actor,
      pg_catalog.jsonb_build_object('visibility', 'private')
    );
  end if;

  return 'private';
end;
$function$;

revoke all on function public.set_candidate_talent_pool_visibility(boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_candidate_talent_pool_visibility(boolean, boolean)
  to authenticated;

-- One shared database-side gate for all employer candidate-pool operations.
-- It requires an active verified company, an active owner/recruiter membership,
-- a current package assignment, and at least one live published listing.
create or replace function public.company_has_talent_pool_access(_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from public.profiles as profile_row
      join public.company_members as member_row
        on member_row.user_id = profile_row.id
       and member_row.company_id = _company_id
       and member_row.status = 'active'
       and member_row.membership_role in ('owner', 'recruiter')
      join public.companies as company_row
        on company_row.id = member_row.company_id
       and company_row.verification_status = 'verified'
      where profile_row.id = (select auth.uid())
        and profile_row.status = 'active'
        and exists (
          select 1
          from public.company_job_package_assignments as assignment_row
          join public.job_packages as package_row
            on package_row.id = assignment_row.package_id
           and package_row.is_active
          where assignment_row.company_id = member_row.company_id
            and assignment_row.revoked_at is null
            and assignment_row.starts_at <= pg_catalog.now()
            and (
              assignment_row.expires_at is null
              or assignment_row.expires_at > pg_catalog.now()
            )
        )
        and exists (
          select 1
          from public.jobs as job_row
          where job_row.company_id = member_row.company_id
            and job_row.status = 'published'
            and job_row.published_at <= pg_catalog.now()
            and job_row.expires_at > pg_catalog.now()
        )
    );
$function$;

revoke all on function public.company_has_talent_pool_access(uuid)
  from public, anon, authenticated;

-- The employer receives professional profile data only. Contact details,
-- CV text and salary expectations are never part of this listing response.
-- Companies without the required package/listing get only three masked cards.
create or replace function public.list_company_talent_pool(
  _company_id uuid,
  _search text default null,
  _location text default null,
  _skill text default null,
  _language text default null,
  _education text default null,
  _license text default null,
  _limit integer default 25,
  _offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_full_access boolean := false;
  v_search text := pg_catalog.left(pg_catalog.btrim(coalesce(_search, '')), 80);
  v_location text := nullif(pg_catalog.left(pg_catalog.btrim(coalesce(_location, '')), 120), '');
  v_skill text := pg_catalog.left(pg_catalog.btrim(coalesce(_skill, '')), 80);
  v_language text := pg_catalog.left(pg_catalog.btrim(coalesce(_language, '')), 80);
  v_education text := pg_catalog.left(pg_catalog.btrim(coalesce(_education, '')), 100);
  v_license text := pg_catalog.left(pg_catalog.btrim(coalesce(_license, '')), 100);
  v_limit integer := coalesce(_limit, 25);
  v_offset integer := coalesce(_offset, 0);
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if _company_id is null then
    raise exception 'A company identifier is required.' using errcode = '22023';
  end if;

  if not public.is_active_company_member(
    _company_id,
    array['owner', 'recruiter']::public.company_role[]
  ) then
    raise exception 'An active company owner or recruiter is required.' using errcode = '42501';
  end if;

  if v_limit < 1 or v_limit > 50 or v_offset < 0 or v_offset > 100000 then
    raise exception 'The candidate-pool page is invalid.' using errcode = '22023';
  end if;

  v_full_access := public.company_has_talent_pool_access(_company_id);

  if not v_full_access then
    with candidate_entries as (
      select
        cp.user_id as candidate_id,
        profile_row.display_name as full_name,
        cp.updated_at,
        cp.headline,
        cp.location,
        cp.summary,
        cp.skills,
        cp.experience,
        cp.education,
        cp.languages,
        cp.certifications
      from public.candidate_profiles as cp
      join public.profiles as profile_row on profile_row.id = cp.user_id
      where cp.visibility = 'public'
        and cp.talent_pool_consent_at is not null
        and cp.talent_pool_consent_version is not null
        and cp.talent_pool_consent_withdrawn_at is null
        and profile_row.status = 'active'
      union all
      select
        entry_row.id as candidate_id,
        entry_row.full_name,
        entry_row.updated_at,
        entry_row.headline,
        entry_row.location,
        entry_row.summary,
        entry_row.skills,
        entry_row.experience,
        entry_row.education,
        entry_row.languages,
        entry_row.certifications
      from public.talent_pool_entries as entry_row
      where entry_row.is_searchable
        and entry_row.consent_confirmed_at is not null
        and entry_row.consent_confirmed_by is not null
        and entry_row.consent_confirmed_version is not null
        and not exists (
          select 1 from auth.users as auth_user
          where pg_catalog.lower(auth_user.email) = pg_catalog.lower(entry_row.email)
        )
    ),
    filtered_candidates as (
      select *
      from candidate_entries
      where (
        v_search = ''
        or pg_catalog.strpos(
          pg_catalog.lower(pg_catalog.concat_ws(
            ' ',
            full_name,
            headline,
            location,
            summary,
            pg_catalog.array_to_string(skills, ' '),
            experience::text,
            education::text,
            languages::text,
            certifications::text
          )),
          pg_catalog.lower(v_search)
        ) > 0
      )
        and (v_location is null or location = v_location)
        and (
          v_skill = ''
          or pg_catalog.strpos(
            pg_catalog.lower(pg_catalog.array_to_string(skills, ' ')),
            pg_catalog.lower(v_skill)
          ) > 0
        )
        and (
          v_language = ''
          or pg_catalog.strpos(pg_catalog.lower(languages::text), pg_catalog.lower(v_language)) > 0
        )
        and (
          v_education = ''
          or pg_catalog.strpos(pg_catalog.lower(education::text), pg_catalog.lower(v_education)) > 0
        )
        and (
          v_license = ''
          or pg_catalog.strpos(pg_catalog.lower(certifications::text), pg_catalog.lower(v_license)) > 0
        )
    )
    select
      (select pg_catalog.count(*)::bigint from filtered_candidates),
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'maskedLabel',
              'Aday #' || pg_catalog.upper(pg_catalog.substr(pg_catalog.md5(candidate_id::text), 1, 6)),
              'headline', headline,
              'location', location,
              'skillCount', pg_catalog.cardinality(skills)
            )
            order by updated_at desc, candidate_id desc
          )
          from (
            select candidate_id, updated_at, headline, location, skills
            from filtered_candidates
            order by updated_at desc, candidate_id desc
            limit 3
          ) as preview_rows
        ),
        '[]'::jsonb
      )
    into v_total, v_items;

    return pg_catalog.jsonb_build_object(
      'fullAccess', false,
      'totalCount', v_total,
      'page', 1,
      'pageSize', 3,
      'items', v_items
    );
  end if;

  with candidate_entries as (
    select
      cp.user_id as candidate_id,
      'member'::text as candidate_type,
      profile_row.display_name as full_name,
      cp.headline,
      cp.location,
      cp.summary,
      cp.skills,
      cp.experience,
      cp.education,
      cp.languages,
      cp.certifications,
      cp.links,
      cp.job_type_preference,
      cp.workplace_mode_preference,
      cp.availability,
      cp.updated_at
    from public.candidate_profiles as cp
    join public.profiles as profile_row on profile_row.id = cp.user_id
    where cp.visibility = 'public'
      and cp.talent_pool_consent_at is not null
      and cp.talent_pool_consent_version is not null
      and cp.talent_pool_consent_withdrawn_at is null
      and profile_row.status = 'active'
    union all
    select
      entry_row.id as candidate_id,
      'external'::text as candidate_type,
      entry_row.full_name,
      entry_row.headline,
      entry_row.location,
      entry_row.summary,
      entry_row.skills,
      entry_row.experience,
      entry_row.education,
      entry_row.languages,
      entry_row.certifications,
      entry_row.links,
      '{}'::text[] as job_type_preference,
      '{}'::text[] as workplace_mode_preference,
      null::text as availability,
      entry_row.updated_at
    from public.talent_pool_entries as entry_row
    where entry_row.is_searchable
      and entry_row.consent_confirmed_at is not null
      and entry_row.consent_confirmed_by is not null
      and entry_row.consent_confirmed_version is not null
      and not exists (
        select 1 from auth.users as auth_user
        where pg_catalog.lower(auth_user.email) = pg_catalog.lower(entry_row.email)
      )
  ),
  filtered_candidates as (
    select *
    from candidate_entries
    where (
      v_search = ''
      or pg_catalog.strpos(
        pg_catalog.lower(pg_catalog.concat_ws(
          ' ',
          full_name,
          headline,
          location,
          summary,
          pg_catalog.array_to_string(skills, ' '),
          experience::text,
          education::text,
          languages::text,
          certifications::text
        )),
        pg_catalog.lower(v_search)
      ) > 0
    )
      and (v_location is null or location = v_location)
      and (
        v_skill = ''
        or pg_catalog.strpos(
          pg_catalog.lower(pg_catalog.array_to_string(skills, ' ')),
          pg_catalog.lower(v_skill)
        ) > 0
      )
      and (
        v_language = ''
        or pg_catalog.strpos(pg_catalog.lower(languages::text), pg_catalog.lower(v_language)) > 0
      )
      and (
        v_education = ''
        or pg_catalog.strpos(pg_catalog.lower(education::text), pg_catalog.lower(v_education)) > 0
      )
      and (
        v_license = ''
        or pg_catalog.strpos(pg_catalog.lower(certifications::text), pg_catalog.lower(v_license)) > 0
      )
  )
  select
    (select pg_catalog.count(*)::bigint from filtered_candidates),
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', candidate_id,
            'candidateType', candidate_type,
            'fullName', full_name,
            'headline', headline,
            'location', location,
            'summary', summary,
            'skills', skills,
            'experience', experience,
            'education', education,
            'languages', languages,
            'certifications', certifications,
            'links', links,
            'jobTypePreference', job_type_preference,
            'workplaceModePreference', workplace_mode_preference,
            'availability', availability,
            'updatedAt', updated_at
          )
          order by updated_at desc, candidate_id desc
        )
        from (
          select *
          from filtered_candidates
          order by updated_at desc, candidate_id desc
          limit v_limit
          offset v_offset
        ) as page_rows
      ),
      '[]'::jsonb
    )
  into v_total, v_items;

  return pg_catalog.jsonb_build_object(
    'fullAccess', true,
    'totalCount', v_total,
    'page', (v_offset / v_limit) + 1,
    'pageSize', v_limit,
    'items', v_items
  );
end;
$function$;

revoke all on function public.list_company_talent_pool(uuid, text, text, text, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_company_talent_pool(uuid, text, text, text, text, text, text, integer, integer)
  to authenticated;

-- Contact is a separate, audited action. A candidate who withdraws consent
-- disappears from search immediately and can no longer be contacted here.
drop function if exists public.get_candidate_contact(uuid);

create or replace function public.get_candidate_contact(
  _company_id uuid,
  _user_id uuid
)
returns table (email text, phone text)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.company_has_talent_pool_access(_company_id) then
    raise exception 'Full candidate-pool access is required.' using errcode = '42501';
  end if;

  select auth_user.email, candidate.phone
  into email, phone
  from public.candidate_profiles as candidate
  join public.profiles as profile_row on profile_row.id = candidate.user_id
  join auth.users as auth_user on auth_user.id = candidate.user_id
  where candidate.user_id = _user_id
    and candidate.visibility = 'public'
    and candidate.talent_pool_consent_at is not null
    and candidate.talent_pool_consent_version is not null
    and candidate.talent_pool_consent_withdrawn_at is null
    and profile_row.status = 'active';

  if not found then
    raise exception 'The candidate is not currently available in the talent pool.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    (select auth.uid()),
    'candidate.talent_pool.contact_viewed',
    'candidate_profile',
    _user_id,
    pg_catalog.jsonb_build_object('company_id', _company_id)
  );

  return next;
end;
$function$;

revoke all on function public.get_candidate_contact(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.get_candidate_contact(uuid, uuid)
  to authenticated;

create or replace function public.get_external_candidate_contact(
  _company_id uuid,
  _entry_id uuid
)
returns table (email text, phone text)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.company_has_talent_pool_access(_company_id) then
    raise exception 'Full candidate-pool access is required.' using errcode = '42501';
  end if;

  select entry_row.email, entry_row.phone
  into email, phone
  from public.talent_pool_entries as entry_row
  where entry_row.id = _entry_id
    and entry_row.is_searchable
    and entry_row.consent_confirmed_at is not null
    and entry_row.consent_confirmed_by is not null
    and entry_row.consent_confirmed_version is not null
    and not exists (
      select 1
      from auth.users as auth_user
      where pg_catalog.lower(auth_user.email) = pg_catalog.lower(entry_row.email)
    );

  if not found then
    raise exception 'The candidate is not currently available in the talent pool.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    (select auth.uid()),
    'candidate.talent_pool.contact_viewed',
    'talent_pool_entry',
    _entry_id,
    pg_catalog.jsonb_build_object('company_id', _company_id)
  );

  return next;
end;
$function$;

revoke all on function public.get_external_candidate_contact(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.get_external_candidate_contact(uuid, uuid)
  to authenticated;

-- An admin may import non-searchable records without consent, but cannot make
-- them visible to employers unless the current AAL2 admin explicitly confirms
-- that every searchable record has the required candidate consent.
drop function if exists public.admin_bulk_import_talent_pool(jsonb);

create or replace function public.admin_bulk_import_talent_pool(
  _entries jsonb,
  _consent_confirmed boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_role text := (select auth.role());
  v_count integer := 0;
  v_entry record;
  v_searchable boolean;
begin
  if v_role = 'service_role' then
    null;
  elsif v_role = 'authenticated' then
    if v_actor is null
       or not exists (
         select 1 from public.profiles as profile_row
         where profile_row.id = v_actor and profile_row.status = 'active'
       )
       or not public.has_platform_role('platform_admin') then
      raise exception 'An active platform administrator is required.'
        using errcode = '42501';
    end if;
  else
    raise exception 'The service role or an authenticated platform administrator is required.'
      using errcode = '42501';
  end if;

  if _entries is null or pg_catalog.jsonb_typeof(_entries) <> 'array'
     or pg_catalog.jsonb_array_length(_entries) not between 1 and 100 then
    raise exception 'The candidate import must contain between 1 and 100 records.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(_entries) as payload(entry)
    where coalesce((payload.entry ->> 'is_searchable')::boolean, false)
  ) and (
    not coalesce(_consent_confirmed, false)
    or v_actor is null
    or not public.has_platform_role('platform_admin')
  ) then
    raise exception 'Explicit candidate consent confirmation by an AAL2 platform administrator is required before publishing imported records.'
      using errcode = '42501';
  end if;

  for v_entry in
    select payload.entry
    from pg_catalog.jsonb_array_elements(_entries) as payload(entry)
  loop
    if pg_catalog.jsonb_typeof(v_entry.entry) <> 'object' then
      raise exception 'Each candidate import item must be an object.'
        using errcode = '22023';
    end if;

    if coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'skills'), 'array') <> 'array'
       or coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'experience'), 'array') <> 'array'
       or coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'education'), 'array') <> 'array'
       or coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'languages'), 'array') <> 'array'
       or coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'certifications'), 'array') <> 'array'
       or coalesce(pg_catalog.jsonb_typeof(v_entry.entry -> 'links'), 'array') <> 'array' then
      raise exception 'Candidate profile sections must be JSON arrays.'
        using errcode = '22023';
    end if;

    v_searchable := coalesce((v_entry.entry ->> 'is_searchable')::boolean, false);

    insert into public.talent_pool_entries (
      email, full_name, phone, headline, location, summary, skills,
      experience, education, languages, certifications, links,
      source, source_ref, is_searchable, consent_confirmed_at,
      consent_confirmed_by, consent_confirmed_version
    ) values (
      (v_entry.entry ->> 'email')::text,
      (v_entry.entry ->> 'full_name')::text,
      (v_entry.entry ->> 'phone')::text,
      (v_entry.entry ->> 'headline')::text,
      (v_entry.entry ->> 'location')::text,
      (v_entry.entry ->> 'summary')::text,
      case
        when pg_catalog.jsonb_typeof(v_entry.entry -> 'skills') = 'array'
          then array(
            select pg_catalog.jsonb_array_elements_text(v_entry.entry -> 'skills')
          )
        else '{}'::text[]
      end,
      coalesce(v_entry.entry -> 'experience', '[]'::jsonb),
      coalesce(v_entry.entry -> 'education', '[]'::jsonb),
      coalesce(v_entry.entry -> 'languages', '[]'::jsonb),
      coalesce(v_entry.entry -> 'certifications', '[]'::jsonb),
      coalesce(v_entry.entry -> 'links', '[]'::jsonb),
      coalesce(v_entry.entry ->> 'source', 'bulk_import'),
      v_entry.entry ->> 'source_ref',
      v_searchable,
      case when v_searchable then pg_catalog.now() else null end,
      case when v_searchable then v_actor else null end,
      case when v_searchable then 'talent-pool-v1-2026-12-14' else null end
    )
    on conflict (email) do update set
      full_name = excluded.full_name,
      phone = excluded.phone,
      headline = excluded.headline,
      location = excluded.location,
      summary = excluded.summary,
      skills = excluded.skills,
      experience = excluded.experience,
      education = excluded.education,
      languages = excluded.languages,
      certifications = excluded.certifications,
      links = excluded.links,
      source = excluded.source,
      source_ref = excluded.source_ref,
      is_searchable = excluded.is_searchable,
      consent_confirmed_at = case
        when excluded.is_searchable then pg_catalog.now()
        else public.talent_pool_entries.consent_confirmed_at
      end,
      consent_confirmed_by = case
        when excluded.is_searchable then v_actor
        else public.talent_pool_entries.consent_confirmed_by
      end,
      consent_confirmed_version = case
        when excluded.is_searchable then 'talent-pool-v1-2026-12-14'
        else public.talent_pool_entries.consent_confirmed_version
      end,
      updated_at = pg_catalog.now();

    v_count := v_count + 1;
  end loop;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'talent_pool.bulk_import', 'talent_pool_entries', null,
    pg_catalog.jsonb_build_object(
      'count', v_count,
      'consent_confirmed', coalesce(_consent_confirmed, false)
    )
  );

  return v_count;
end;
$function$;

revoke all on function public.admin_bulk_import_talent_pool(jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_bulk_import_talent_pool(jsonb, boolean)
  to authenticated, service_role;

commit;
