begin;

-- Candidate-only public contact entitlement. An active employer account (even
-- one that also has a candidate profile) does not receive other companies'
-- phone, e-mail or street address on job pages and public directories.
create or replace function public.can_view_employer_contacts()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
    )
    and exists (
      select 1
      from public.candidate_profiles as candidate_profile
      where candidate_profile.user_id = (select auth.uid())
    )
    and not exists (
      select 1
      from public.company_members as employer_membership
      where employer_membership.user_id = (select auth.uid())
        and employer_membership.status = 'active'
    );
$function$;

revoke all on function public.can_view_employer_contacts()
  from public, anon, authenticated, service_role;
grant execute on function public.can_view_employer_contacts()
  to authenticated;


drop policy if exists companies_read_verified_active on public.companies;
create policy companies_read_verified_active
  on public.companies for select to authenticated
  using (
    verification_status = 'verified'
    and public.can_view_employer_contacts()
  );

drop policy if exists company_directory_overrides_read_active
  on public.company_directory_overrides;
create policy company_directory_overrides_read_active
  on public.company_directory_overrides
  for select to authenticated
  using (public.can_view_employer_contacts());

-- Preserve companies_read_active_member for an employer's own company
-- management and companies_read_platform_admin for platform administrators.
create or replace function public.redact_unregistered_job_contacts(_value text)
returns text
language sql
immutable
strict
set search_path = ''
as $function$
  select pg_catalog.btrim(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(
          pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(
          pg_catalog.regexp_replace(
            pg_catalog.regexp_replace(
              pg_catalog.regexp_replace(
                pg_catalog.regexp_replace(
                  pg_catalog.regexp_replace(
                    _value,
                    '(^|[^[:alnum:]_])((Açık[[:space:]]+adres|Açık[[:space:]]+konum|Tam[[:space:]]+adres|Şirket(in)?[[:space:]]+adresi|İş[[:space:]]*yeri[[:space:]]+adresi|İşyeri[[:space:]]+adresi|Adres|Address|Full[[:space:]]+address|Office[[:space:]]+address|Company[[:space:]]+address|Registered[[:space:]]+address|Head[[:space:]]+office)[[:space:]]*[:：-][[:space:]]*)[^;.!?\r\n]+',
                    '\1',
                    'gi'
                  ),
                  '(^|[^[:alnum:]_])((E-?posta|E-?mail|Email)[[:space:]]*[:：-][[:space:]]*)',
                  '\1',
                  'gi'
                ),
                '(^|[^[:alnum:]_])((İletişim([[:space:]]+ve[[:space:]]+başvuru)?|Başvuru([[:space:]]+Tel)?|WhatsApp([[:space:]]+CV)?([[:space:]]+Başvuru)?|Telefon([[:space:]]+numarası)?|Tel\.?|GSM|Phone([[:space:]]+number)?|Telephone|Call|Contact([[:space:]]+(details|information))?)[[:space:]]*[:：-][[:space:]]*)[^;.!?\r\n]+',
                '\1',
                'gi'
              ),
              '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}',
              '',
              'gi'
            ),
            '(^|[^[:digit:]])((\+|00)[[:space:].()/-]*[1-9][0-9]{0,2}[[:space:].()/-]*[0-9][0-9[:space:].()/-]{4,}[0-9])([^[:digit:]]|$)',
            '\1\4',
            'g'
          ),
          '(^|[^[:digit:]])((90|357)[[:space:].()/-]*[0-9][0-9[:space:].()/-]{5,}[0-9])([^[:digit:]]|$)',
          '\1\4',
          'g'
        ),
        '(^|[^[:digit:]])(0?5[0-9]{2}[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2}|0?392[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2})([^[:digit:]]|$)',
        '\1\3',
        'g'
      ),
      '[[:blank:]]*[;,:|][[:blank:]]*([;,:|][[:blank:]]*)+',
      ' ',
      'g'
    ),
    '([.!?][[:space:]]*){2,}',
    '. ',
    'g'
  ),
  '[[:blank:]]{2,}',
  ' ',
  'g'
),
E' \\t\\r\\n;,:|'
);
$function$;

revoke all on function public.redact_unregistered_job_contacts(text)
  from public, anon, authenticated, service_role;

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
  v_can_view_employer_contacts boolean := public.can_view_employer_contacts();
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
      case
        when j.publication_source = 'source_site' then c.logo_url
        else null
      end as company_logo_url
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
            'summary', case when v_can_view_employer_contacts then p.summary else public.redact_unregistered_job_contacts(p.summary) end,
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
                nullif(
                  case
                    when v_can_view_employer_contacts then p.company_profile_description
                    else public.redact_unregistered_job_contacts(p.company_profile_description)
                  end,
                  ''
                ),
              'categories', p.company_categories,
              'website', p.company_website,
              'municipality', null,
              'source_profile_url',
                case
                  when p.publication_source = 'source_site'
                    then p.company_source_profile_url
                  else null
                end,
              'logo_url', p.company_logo_url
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
  v_can_view_employer_contacts boolean := false;
  v_result jsonb;
begin
  v_can_view_employer_contacts := public.can_view_employer_contacts();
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
        when v_can_view_employer_contacts then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_can_view_employer_contacts then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_can_view_employer_contacts then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_can_view_employer_contacts then j.responsibilities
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
        case when v_can_view_employer_contacts then c.phone else null end,
      'public_email',
        case when v_can_view_employer_contacts then c.public_email else null end,
      'address',
        case when v_can_view_employer_contacts then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_can_view_employer_contacts then c.profile_description
            else public.redact_unregistered_job_contacts(c.profile_description)
          end,
          ''
        ),
      'categories', c.categories,
      'website', c.website,
      'municipality', c.municipality,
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

create or replace function public.search_public_job_previews(
  _query text default '',
  _district text default null,
  _job_type text default null,
  _workplace_mode text default null,
  _page integer default 1
)
returns table (
  job_title text,
  company_name text,
  job_slug text,
  job_summary text,
  job_type text,
  workplace_mode text,
  district text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := pg_catalog.btrim(coalesce(_query, ''));
  v_like_query text;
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

  return query
  with filtered_jobs as materialized (
    select
      j.id,
      j.title as job_title,
      j.slug as job_slug,
      case
        when public.can_view_employer_contacts() then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end as job_summary,
      j.job_type,
      j.workplace_mode,
      j.district,
      c.name as company_name,
      j.published_at
    from public.jobs as j
    join public.companies as c on c.id = j.company_id
    where j.status = 'published'
      and j.published_at <= pg_catalog.now()
      and j.expires_at > pg_catalog.now()
      and (
        (
          c.verification_status = 'verified'
        )
        or (
          public.is_public_source_job(j.id)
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
  page_jobs as (
    select f.id, f.job_title, f.job_slug, f.job_summary, f.job_type, f.workplace_mode, f.district, f.company_name, f.published_at
    from filtered_jobs as f
    order by f.published_at desc, f.id desc
    limit 6
    offset ((_page - 1) * 6)
  ),
  result_count as (
    select pg_catalog.count(*) as total_count
    from filtered_jobs
  )
  select p.job_title, p.company_name, p.job_slug, p.job_summary, p.job_type, p.workplace_mode, p.district, c.total_count
  from result_count as c
  left join page_jobs as p on true
  order by p.published_at desc nulls last, p.id desc nulls last;
end;
$$;

create or replace function public.search_public_job_companies()
returns table (
  company_name text,
  company_slug text,
  active_job_count bigint,
  profile_description text,
  categories text[],
  website text,
  municipality text,
  source_profile_url text,
  logo_url text,
  source_sites text[],
  source_listing_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.name,
    c.slug,
    pg_catalog.count(*) as active_job_count,
    nullif(
      case
        when public.can_view_employer_contacts() then c.profile_description
        else public.redact_unregistered_job_contacts(c.profile_description)
      end,
      ''
    ),
    c.categories,
    c.website,
    c.municipality,
    c.source_profile_url,
    c.logo_url,
    pg_catalog.array_agg(
      distinct source_import.source
      order by source_import.source
    ),
    pg_catalog.min(
      case
        when source_import.source = 'iskibris'
          and source_import.source_job_id ~ '^[0-9]{1,18}$'
          then 'https://www.iskibris.com/jobs/' || source_import.source_job_id
        when source_import.source = 'isbulkibris'
          and source_import.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then 'https://isbulkibris.com/jobs/' || source_import.source_job_id
        else null
      end
    )
  from public.jobs as j
  join public.companies as c on c.id = j.company_id
  join public.job_source_imports as source_import
    on source_import.job_id = j.id
  where j.status = 'published'
    and j.published_at <= pg_catalog.now()
    and j.expires_at > pg_catalog.now()
    and j.publication_source = 'source_site'
    and public.is_public_source_job(j.id)
  group by
    c.id,
    c.name,
    c.slug,
    c.profile_description,
    c.categories,
    c.website,
    c.municipality,
    c.source_profile_url,
    c.logo_url
  order by c.name collate "C", c.slug;
$$;

revoke all on function public.search_public_jobs(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_public_jobs(text, text, text, text, integer)
  to anon, authenticated;

revoke all on function public.get_public_job_details(text)
  from public, anon, authenticated;
grant execute on function public.get_public_job_details(text)
  to anon, authenticated;

revoke all on function public.search_public_job_previews(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_public_job_previews(text, text, text, text, integer)
  to anon, authenticated;

revoke all on function public.search_public_job_companies()
  from public, anon, authenticated;
grant execute on function public.search_public_job_companies()
  to anon, authenticated;

commit;
