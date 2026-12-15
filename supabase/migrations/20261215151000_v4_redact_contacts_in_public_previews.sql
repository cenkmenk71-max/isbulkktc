begin;

-- These two public RPCs expose free-text job summaries and imported employer
-- profiles outside the job-detail route. Keep their public content, but redact
-- embedded employer phone/e-mail/full-address values for anonymous and
-- suspended visitors. Active signed-in members may receive the complete text.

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
        when exists (
          select 1
          from public.profiles as actor_profile
          where actor_profile.id = (select auth.uid())
            and actor_profile.status = 'active'
        ) then j.summary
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


revoke all on function public.search_public_job_previews(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_public_job_previews(text, text, text, text, integer)
  to anon, authenticated;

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
        when exists (
          select 1
          from public.profiles as actor_profile
          where actor_profile.id = (select auth.uid())
            and actor_profile.status = 'active'
        ) then c.profile_description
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


revoke all on function public.search_public_job_companies()
  from public, anon, authenticated;
grant execute on function public.search_public_job_companies()
  to anon, authenticated;

commit;
