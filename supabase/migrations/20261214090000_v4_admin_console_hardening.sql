-- Admin-console hardening: keep imported candidate contact data private,
-- and allow administrators to manage legal content in the seventh locale.
begin;

-- A searchable flag is not an authorization boundary. The previous policy let
-- every authenticated account read imported candidate names, e-mails and phone
-- numbers directly through the Data API. Keep the reviewed column grants, but
-- scope row visibility to an active, AAL2 platform administrator.
alter table public.talent_pool_entries enable row level security;
alter table public.talent_pool_entries force row level security;

drop policy if exists talent_pool_entries_read_searchable
  on public.talent_pool_entries;
drop policy if exists talent_pool_entries_read_admin
  on public.talent_pool_entries;

create policy talent_pool_entries_read_admin
  on public.talent_pool_entries
  for select
  to authenticated
  using ((select public.has_platform_role('platform_admin')));

-- FAQ management already supported Hebrew; legal-document administration
-- accidentally stopped at six locales even though routing and account locales
-- support all seven. Do not seed untranslated Hebrew legal copy: this only makes
-- an administrator-authored Hebrew document storable and publicly readable.
alter table public.site_content
  drop constraint if exists site_content_locale_check;

alter table public.site_content
  add constraint site_content_locale_check
  check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he'));

create or replace function public.get_public_site_content(
  _locale text,
  _keys text[] default null
)
returns table (
  content_key text,
  locale text,
  document jsonb,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if _locale is null or _locale not in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he') then
    raise exception 'An unsupported content locale was requested.'
      using errcode = '22023';
  end if;

  if _keys is not null and (
    pg_catalog.cardinality(_keys) > 200
    or exists (
      select 1 from pg_catalog.unnest(_keys) as key(value)
      where value is null or pg_catalog.char_length(value) > 120
    )
  ) then
    raise exception 'The requested content key list is invalid.'
      using errcode = '22023';
  end if;

  return query
  select
    c.content_key,
    c.locale,
    c.document,
    c.updated_at
  from public.site_content as c
  where c.locale = _locale
    and (_keys is null or c.content_key = any (_keys))
  order by c.content_key;
end;
$function$;

create or replace function public.admin_upsert_site_content(
  _content_key text,
  _locale text,
  _document jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_key text := pg_catalog.btrim(_content_key);
begin
  if not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if v_key is null
     or v_key !~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
     or pg_catalog.char_length(v_key) not between 2 and 120
     or _locale is null
     or _locale not in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he')
     or _document is null
     or pg_catalog.jsonb_typeof(_document) <> 'object'
     or pg_catalog.pg_column_size(_document) > 65536 then
    raise exception 'The managed content document is invalid.'
      using errcode = '22023';
  end if;

  -- Legal documents have a fixed shape so malformed content cannot silently
  -- fall back to bundled text after an apparently successful save.
  if v_key like 'legal.%' then
    if coalesce(pg_catalog.jsonb_typeof(_document -> 'title'), 'null') <> 'string'
       or pg_catalog.char_length(_document ->> 'title') not between 1 and 300
       or coalesce(pg_catalog.jsonb_typeof(_document -> 'intro'), 'null') <> 'string'
       or pg_catalog.char_length(_document ->> 'intro') not between 1 and 2000
       or coalesce(pg_catalog.jsonb_typeof(_document -> 'updated'), 'null') <> 'string'
       or pg_catalog.char_length(_document ->> 'updated') not between 1 and 120
       or coalesce(pg_catalog.jsonb_typeof(_document -> 'sections'), 'null') <> 'array'
       or pg_catalog.jsonb_array_length(_document -> 'sections') not between 1 and 40
       or exists (
         select 1
         from pg_catalog.jsonb_array_elements(_document -> 'sections') as section(value)
         where coalesce(pg_catalog.jsonb_typeof(section.value -> 'title'), 'null') <> 'string'
           or pg_catalog.char_length(section.value ->> 'title') not between 1 and 300
           or coalesce(pg_catalog.jsonb_typeof(section.value -> 'paragraphs'), 'null') <> 'array'
           or pg_catalog.jsonb_array_length(section.value -> 'paragraphs') not between 1 and 40
           or exists (
             select 1
             from pg_catalog.jsonb_array_elements(section.value -> 'paragraphs') as paragraph(value)
             where pg_catalog.jsonb_typeof(paragraph.value) <> 'string'
               or pg_catalog.char_length(paragraph.value #>> '{}') not between 1 and 4000
           )
       ) then
      raise exception 'The legal document is invalid.'
        using errcode = '22023';
    end if;
  end if;

  insert into public.site_content (content_key, locale, document, updated_by)
  values (v_key, _locale, _document, v_actor)
  on conflict (content_key, locale)
  do update set document = excluded.document, updated_by = excluded.updated_by;

  insert into public.audit_logs (actor_id, action, resource_type, metadata_redacted)
  values (
    v_actor,
    'content.site.upsert',
    'site_content',
    pg_catalog.jsonb_build_object('content_key', v_key, 'locale', _locale)
  );
end;
$function$;


-- Delete an imported candidate through a database-enforced AAL2 boundary and
-- record the operation without copying candidate contact data into the audit log.
create or replace function public.admin_delete_talent_pool_entry(_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _entry_id is null then
    raise exception 'A candidate record identifier is required.'
      using errcode = '22023';
  end if;

  delete from public.talent_pool_entries
  where id = _entry_id;

  if not found then
    raise exception 'The imported candidate record was not found.'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor,
    'talent_pool.entry.deleted',
    'talent_pool_entry',
    _entry_id,
    pg_catalog.jsonb_build_object('entry_id', _entry_id)
  );
end;
$function$;

revoke all on function public.admin_delete_talent_pool_entry(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_delete_talent_pool_entry(uuid)
  to authenticated;


-- Correct JSONB skills extraction in the imported-candidate RPC and keep the
-- maximum batch size consistent with the server-side import schema.
create or replace function public.admin_bulk_import_talent_pool(_entries jsonb)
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
begin
  if v_role = 'service_role' then
    null;
  elsif v_role = 'authenticated' then
    if v_actor is null
       or not exists (
         select 1 from public.profiles as p
         where p.id = v_actor and p.status = 'active'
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

    insert into public.talent_pool_entries (
      email, full_name, phone, headline, location, summary, skills,
      experience, education, languages, certifications, links,
      source, source_ref, is_searchable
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
      coalesce((v_entry.entry ->> 'is_searchable')::boolean, true)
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
      updated_at = pg_catalog.now();

    v_count := v_count + 1;
  end loop;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'talent_pool.bulk_import', 'talent_pool_entries', null,
    pg_catalog.jsonb_build_object('count', v_count)
  );

  return v_count;
end;
$function$;

revoke all on function public.admin_bulk_import_talent_pool(jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_bulk_import_talent_pool(jsonb)
  to authenticated;

commit;
