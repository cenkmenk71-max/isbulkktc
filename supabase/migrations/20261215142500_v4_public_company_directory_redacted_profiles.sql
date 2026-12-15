begin;

-- Public company directory descriptions are free text and can contain
-- phone numbers, e-mail addresses or labelled street addresses even when the
-- dedicated contact columns are revoked. Do not let anon read this raw text
-- through PostgREST; expose only a redacted projection through SECURITY DEFINER
-- functions below.
revoke select (profile_description)
  on table public.companies from public, anon;
revoke select (profile_description)
  on table public.company_directory_overrides from public, anon;

create or replace function public.get_public_directory_companies()
returns table (
  id uuid,
  name text,
  slug text,
  verification_status text,
  profile_description text,
  categories text[],
  website text,
  municipality text,
  directory_entry_id text,
  directory_location_index integer,
  source_profile_url text,
  logo_url text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    c.id,
    c.name,
    c.slug,
    c.verification_status::text,
    nullif(public.redact_unregistered_job_contacts(c.profile_description), ''),
    c.categories,
    c.website,
    c.municipality,
    c.directory_entry_id,
    c.directory_location_index,
    c.source_profile_url,
    c.logo_url,
    c.created_at,
    c.updated_at
  from public.companies as c
  where c.verification_status = 'verified'
  order by c.name;
$function$;

create or replace function public.get_public_directory_overrides()
returns table (
  directory_entry_id text,
  directory_location_index integer,
  company_name text,
  profile_description text,
  categories text[],
  website text,
  municipality text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    o.directory_entry_id,
    o.directory_location_index,
    o.company_name,
    nullif(public.redact_unregistered_job_contacts(o.profile_description), ''),
    o.categories,
    o.website,
    o.municipality,
    o.updated_at
  from public.company_directory_overrides as o
  order by o.company_name, o.directory_entry_id, o.directory_location_index;
$function$;

revoke all on function public.get_public_directory_companies()
  from public, anon, authenticated;
revoke all on function public.get_public_directory_overrides()
  from public, anon, authenticated;
grant execute on function public.get_public_directory_companies()
  to anon, authenticated;
grant execute on function public.get_public_directory_overrides()
  to anon, authenticated;

commit;
