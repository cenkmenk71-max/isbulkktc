begin;

-- Keep verified company names and public-profile metadata discoverable, but
-- make phone, public email and street address member-only at the table boundary.
revoke all on table public.companies from public, anon;
revoke select (phone, public_email, address) on table public.companies from public, anon;
grant select (
  id, name, slug, verification_status, profile_description, categories, website,
  municipality, directory_entry_id, directory_location_index, source_profile_url,
  logo_url, created_at, updated_at
) on table public.companies to anon;

-- Company owners can publish reviewed directory overrides. Those overrides
-- must not re-publish their submitted phone, e-mail or street address to guests.
revoke all on table public.company_directory_overrides from public, anon;
revoke select (phone, public_email, address)
  on table public.company_directory_overrides from public, anon;
grant select (
  directory_entry_id, directory_location_index, company_name,
  profile_description, categories, website, municipality, updated_at
) on table public.company_directory_overrides to anon;

drop policy if exists company_directory_overrides_read_public
  on public.company_directory_overrides;
drop policy if exists company_directory_overrides_read_active
  on public.company_directory_overrides;
create policy company_directory_overrides_read_public
  on public.company_directory_overrides
  for select to anon
  using (true);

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

-- Split anonymous and authenticated company policies. Suspended/closed accounts
-- must not regain access through a broad verified-company or membership policy.
drop policy if exists companies_read_verified on public.companies;
drop policy if exists companies_read_verified_active on public.companies;
create policy companies_read_verified
  on public.companies for select to anon
  using (verification_status = 'verified');

create policy companies_read_verified_active
  on public.companies for select to authenticated
  using (
    verification_status = 'verified'
    and exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

drop policy if exists companies_read_active_member on public.companies;
create policy companies_read_active_member
  on public.companies for select to authenticated
  using (
    public.is_active_company_member(id, null)
    and exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

drop policy if exists companies_read_platform_admin on public.companies;
create policy companies_read_platform_admin
  on public.companies for select to authenticated
  using (
    public.has_platform_role('platform_admin')
    and exists (
      select 1 from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
  );

-- Private helper used only by the SECURITY DEFINER public-job RPCs.
-- It leaves normal wording such as "iletişim becerileri" intact.
create or replace function public.redact_unregistered_job_contacts(_value text)
returns text
language sql
immutable
strict
set search_path = ''
as $function$
  select
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(
          pg_catalog.regexp_replace(
            pg_catalog.regexp_replace(
              _value,
              '(^|[^[:alnum:]_])((Açık[[:space:]]+adres|Tam[[:space:]]+adres|Şirket(?:in)?[[:space:]]+adresi|İş[[:space:]]*yeri[[:space:]]+adresi|İşyeri[[:space:]]+adresi|Adres|Address|Full[[:space:]]+address|Office[[:space:]]+address|Company[[:space:]]+address|Location)[[:space:]]*[:：-][[:space:]]*)[^;\r\n]+',
              '\1[Tam konum üyeler için gizlidir]',
              'gi'
            ),
            '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}',
            '[E-posta üyeler için gizlidir]',
            'gi'
          ),
          '(^|[^[:digit:]])((\+|00)[[:space:].()/-]*[1-9][0-9]{0,2}[[:space:].()/-]*[0-9][0-9[:space:].()/-]{4,}[0-9])([^[:digit:]]|$)',
          '\1[Telefon üyeler için gizlidir]\4',
          'g'
        ),
        '(^|[^[:digit:]])((90|357)[[:space:].()/-]*[0-9][0-9[:space:].()/-]{5,}[0-9])([^[:digit:]]|$)',
        '\1[Telefon üyeler için gizlidir]\4',
        'g'
      ),
      '(^|[^[:digit:]])(0?5[0-9]{2}[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2}|0?392[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2})([^[:digit:]]|$)',
      '\1[Telefon üyeler için gizlidir]\3',
      'g'
    );
$function$;

revoke all on function public.redact_unregistered_job_contacts(text)
  from public, anon, authenticated, service_role;

-- Search cards do not need full detail, requirements or responsibilities.
create or replace function public.search_public_jobs(
  _query text default '',
  _district text default null,
  _job_type text default null,
  _workplace_mode text default null,
  _page integer default 1
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := pg_catalog.btrim(coalesce(_query, ''));
  v_like_query text;
  v_result jsonb;
begin
  if pg_catalog.char_length(v_query) > 160
    or _page is null
    or _page < 1
    or _page > 1000
    or (
      _district is not null
      and _district not in (
        'Lefkoşa', 'Mağusa', 'Girne', 'İskele', 'Güzelyurt', 'Lefke'
      )
    )
    or (
      _job_type is not null
      and _job_type not in (
        'full_time', 'part_time', 'contract', 'temporary', 'internship', 'freelance'
      )
    )
    or (
      _workplace_mode is not null
      and _workplace_mode not in ('on_site', 'hybrid', 'remote')
    )
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid public job search filters.';
  end if;

  v_like_query := '%' ||
    pg_catalog.replace(
      pg_catalog.replace(
        pg_catalog.replace(v_query, E'\\', E'\\\\'),
        '%',
        E'\\%'
      ),
      '_',
      E'\\_'
    ) || '%';

  with filtered_jobs as materialized (
    select
      j.id,
      j.company_id,
      j.title,
      j.slug,
      j.summary,
      j.description,
      j.requirements,
      j.responsibilities,
      j.job_type,
      j.workplace_mode,
      j.district,
      j.published_at,
      j.expires_at,
      case
        when j.publication_source = 'platform' then j.updated_at
        else coalesce(
          source_import.source_updated_at,
          source_import.source_published_at,
          j.published_at
        )
      end as modified_at,
      j.publication_source,
      source_import.source as source_site,
      source_import.source_job_id,
      c.name as company_name,
      c.slug as company_slug,
      c.profile_description as company_profile_description,
      c.categories as company_categories,
      c.website as company_website,
      c.municipality as company_municipality,
      c.source_profile_url as company_source_profile_url,
      c.logo_url as company_logo_url
    from public.jobs as j
    join public.companies as c on c.id = j.company_id
    left join public.job_source_imports as source_import
      on source_import.job_id = j.id
    where j.status = 'published'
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
      )
      and (_district is null or j.district = _district)
      and (_job_type is null or j.job_type = _job_type)
      and (_workplace_mode is null or j.workplace_mode = _workplace_mode)
      and (
        v_query = ''
        or j.search_vector @@ pg_catalog.websearch_to_tsquery(
          'public.job_search_unaccent'::pg_catalog.regconfig,
          v_query
        )
        or c.name ilike v_like_query escape E'\\'
      )
  ),
  result_count as (
    select pg_catalog.count(*) as total_count
    from filtered_jobs
  ),
  ordered_jobs as (
    select
      f.*,
      pg_catalog.row_number() over (
        order by f.published_at desc, f.id desc
      ) as row_number
    from filtered_jobs as f
  ),
  page_jobs as (
    select o.*
    from ordered_jobs as o
    cross join result_count as c
    where o.row_number > (
      least(
        _page,
        greatest(
          1,
          pg_catalog.ceil(c.total_count::numeric / 20)::integer
        )
      ) - 1
    ) * 20
      and o.row_number <= least(
        _page,
        greatest(
          1,
          pg_catalog.ceil(c.total_count::numeric / 20)::integer
        )
      ) * 20
  )
  select pg_catalog.jsonb_build_object(
    'jobs',
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', p.id,
            'company_id', p.company_id,
            'title', p.title,
            'slug', p.slug,
            'summary', public.redact_unregistered_job_contacts(p.summary),
            'job_type', p.job_type,
            'workplace_mode', p.workplace_mode,
            'district', p.district,
            'published_at', p.published_at,
            'expires_at', p.expires_at,
            'modified_at', p.modified_at,
            'publication_source', p.publication_source,
            'source_site', p.source_site,
            'source_listing_url',
              case
                when p.source_site = 'iskibris'
                  and p.source_job_id ~ '^[0-9]{1,18}$'
                  then 'https://www.iskibris.com/jobs/' || p.source_job_id
                when p.source_site = 'isbulkibris'
                  and p.source_job_id ~
                    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then 'https://isbulkibris.com/jobs/' || p.source_job_id
                else null
              end,
            'company', pg_catalog.jsonb_build_object(
              'id', p.company_id,
              'name', p.company_name,
              'slug', p.company_slug,
              'profile_description',
                case
                  when p.publication_source = 'source_site'
                    then nullif(
                      public.redact_unregistered_job_contacts(p.company_profile_description),
                      ''
                    )
                  else null
                end,
              'categories',
                case
                  when p.publication_source = 'source_site'
                    then p.company_categories
                  else '{}'::text[]
                end,
              'website',
                case
                  when p.publication_source = 'source_site'
                    then p.company_website
                  else null
                end,
              'municipality', null,
              'source_profile_url',
                case
                  when p.publication_source = 'source_site'
                    then p.company_source_profile_url
                  else null
                end,
              'logo_url',
                case
                  when p.publication_source = 'source_site'
                    then p.company_logo_url
                  else null
                end
            )
          )
          order by p.published_at desc, p.id desc
        )
        from page_jobs as p
      ),
      '[]'::jsonb
    ),
    'total', c.total_count,
    'page',
    least(
      _page,
      greatest(
        1,
        pg_catalog.ceil(c.total_count::numeric / 20)::integer
      )
    ),
    'pageSize', 20
  )
  into v_result
  from result_count as c;

  return v_result;
end;
$$;

create or replace function public.get_public_job_details(_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_has_active_account boolean := false;
  v_result jsonb;
begin
  select exists (
    select 1
    from public.profiles as actor_profile
    where actor_profile.id = v_actor_id
      and actor_profile.status = 'active'
  ) into v_has_active_account;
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
        when v_has_active_account then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_has_active_account then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_has_active_account then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_has_active_account then j.responsibilities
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
        case when v_has_active_account then c.phone else null end,
      'public_email',
        case when v_has_active_account then c.public_email else null end,
      'address',
        case when v_has_active_account then c.address else null end,
      'profile_description',
        case
          when j.publication_source = 'source_site' then nullif(
            case
              when v_has_active_account then c.profile_description
              else public.redact_unregistered_job_contacts(c.profile_description)
            end,
            ''
          )
          else null
        end,
      'categories',
        case
          when j.publication_source = 'source_site'
            then c.categories
          else '{}'::text[]
        end,
      'website',
        case
          when j.publication_source = 'source_site' then c.website
          else null
        end,
      'municipality',
        case when v_has_active_account then c.municipality else null end,
      'source_profile_url',
        case
          when j.publication_source = 'source_site' then c.source_profile_url
          else null
        end,
      'logo_url',
        case
          when j.publication_source = 'source_site' then c.logo_url
          else null
        end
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

revoke all on function public.search_public_jobs(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_public_jobs(text, text, text, text, integer)
  to anon, authenticated;

revoke all on function public.get_public_job_details(text)
  from public, anon, authenticated;
grant execute on function public.get_public_job_details(text)
  to anon, authenticated;

commit;
