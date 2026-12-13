-- Bring managed site content into line with the seven application locales.
-- FAQ already supports Hebrew; site_content and its two RPCs were left at six.
-- No content is seeded here: the AAL2 platform-admin workflow remains the only
-- way to publish translated legal/site documents.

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
as $$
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
$$;

create or replace function public.admin_upsert_site_content(
  _content_key text,
  _locale text,
  _document jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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

  -- Legal documents have a fixed shape (title/intro/updated/sections). Checking
  -- it here gives the administrator immediate feedback instead of a document
  -- that silently fails to parse and falls back to the bundled copy at render.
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
$$;

-- Reassert the intended RPC boundaries without broadening service-role access.
revoke all on function public.get_public_site_content(text, text[])
  from public, anon, authenticated;
grant execute on function public.get_public_site_content(text, text[])
  to anon, authenticated;

revoke all on function public.admin_upsert_site_content(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_upsert_site_content(text, text, jsonb)
  to authenticated;
