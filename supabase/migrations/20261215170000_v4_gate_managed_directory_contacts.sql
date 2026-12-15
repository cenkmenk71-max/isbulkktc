begin;

-- The anonymous managed directory is a public discovery surface only.
-- Keep business name, categories, district and website available, but never
-- return a branch phone, e-mail or full street address to anon or to a
-- suspended/closed account.
create or replace function public.get_public_directory()
returns table (
  directory_entry_id text,
  name text,
  categories text[],
  logo_file text,
  logo_width integer,
  logo_height integer,
  locations jsonb
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    c.directory_entry_id,
    c.name,
    c.categories,
    c.logo_file,
    c.logo_width,
    c.logo_height,
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'address', null::text,
            'municipality', l.municipality,
            'phone', null::text,
            'website', l.website,
            'email', null::text
          )
          order by l.location_index
        )
        from public.directory_locations as l
        where l.directory_entry_id = c.directory_entry_id
      ),
      '[]'::jsonb
    ) as locations
  from public.directory_companies as c
  order by c.name, c.directory_entry_id;
$function$;

-- Authenticated active members receive the same directory structure with full
-- branch contact details. No user id/status flag is accepted from the caller:
-- the session and profile status are verified in Postgres on every request.
create or replace function public.get_active_member_directory()
returns table (
  directory_entry_id text,
  name text,
  categories text[],
  logo_file text,
  logo_width integer,
  logo_height integer,
  locations jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
begin
  if v_actor_id is null
     or not exists (
       select 1
       from public.profiles as actor_profile
       where actor_profile.id = v_actor_id
         and actor_profile.status = 'active'
     )
  then
    raise exception using
      errcode = '42501',
      message = 'An active signed-in account is required to view directory contacts.';
  end if;

  return query
  select
    c.directory_entry_id,
    c.name,
    c.categories,
    c.logo_file,
    c.logo_width,
    c.logo_height,
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'address', l.address,
            'municipality', l.municipality,
            'phone', l.phone,
            'website', l.website,
            'email', l.email
          )
          order by l.location_index
        )
        from public.directory_locations as l
        where l.directory_entry_id = c.directory_entry_id
      ),
      '[]'::jsonb
    ) as locations
  from public.directory_companies as c
  order by c.name, c.directory_entry_id;
end;
$function$;

-- Preserve public access to the redacted projection only. The member projection
-- is not executable by PUBLIC or anon and requires an active authenticated user.
revoke all on function public.get_public_directory()
  from public, anon, authenticated;
grant execute on function public.get_public_directory()
  to anon, authenticated;

revoke all on function public.get_active_member_directory()
  from public, anon, authenticated;
grant execute on function public.get_active_member_directory()
  to authenticated;

commit;
