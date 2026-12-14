begin;

create table if not exists public.employer_prospects (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (char_length(source_key) between 3 and 80),
  employer_name text check (employer_name is null or char_length(employer_name) between 2 and 160),
  publisher_name text not null check (char_length(publisher_name) between 2 and 160),
  role_titles text[] not null default '{}',
  location text,
  source_contact_phone text check (source_contact_phone is null or char_length(source_contact_phone) between 4 and 40),
  source_contact_email text check (source_contact_email is null or char_length(source_contact_email) between 3 and 254),
  source_pages smallint[] not null default '{}',
  source_excerpt text not null default '',
  source_reference text not null default 'source not recorded',
  status text not null default 'new'
    check (status in ('new', 'researching', 'contacted', 'verified', 'converted', 'closed')),
  internal_note text check (internal_note is null or char_length(internal_note) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists employer_prospects_status_created_idx
  on public.employer_prospects(status, created_at desc);
create index if not exists employer_prospects_employer_name_idx
  on public.employer_prospects(lower(employer_name))
  where employer_name is not null;
create index if not exists employer_prospects_reviewed_by_idx
  on public.employer_prospects(reviewed_by);

alter table public.employer_prospects enable row level security;
revoke all on table public.employer_prospects from public, anon, authenticated;
grant select, insert, update, delete on table public.employer_prospects to service_role;

create or replace function public.admin_list_employer_prospects()
returns table (
  id uuid,
  source_key text,
  employer_name text,
  publisher_name text,
  role_titles text[],
  location text,
  source_contact_phone text,
  source_contact_email text,
  source_pages smallint[],
  source_excerpt text,
  source_reference text,
  status text,
  internal_note text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
stable
as $$
begin
  if (select auth.uid()) is null
     or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
     or not public.has_platform_role('platform_admin')
     or not exists (
       select 1 from public.profiles p
       where p.id = (select auth.uid()) and p.status = 'active'
     ) then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  return query
  select p.id, p.source_key, p.employer_name, p.publisher_name, p.role_titles,
         p.location, p.source_contact_phone, p.source_contact_email, p.source_pages,
         p.source_excerpt, p.source_reference, p.status, p.internal_note,
         p.created_at, p.updated_at
  from public.employer_prospects p
  order by
    case p.status
      when 'new' then 0
      when 'researching' then 1
      when 'contacted' then 2
      when 'verified' then 3
      when 'converted' then 4
      else 5
    end,
    p.created_at desc;
end;
$$;

create or replace function public.admin_update_employer_prospect(
  _prospect_id uuid,
  _status text,
  _internal_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_previous_status text;
begin
  if v_actor is null
     or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
     or not public.has_platform_role('platform_admin')
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _status is null
     or _status not in ('new', 'researching', 'contacted', 'verified', 'converted', 'closed')
     or char_length(coalesce(_internal_note, '')) > 2000 then
    raise exception 'The prospect status or note is invalid.'
      using errcode = '22023';
  end if;

  select status into v_previous_status
  from public.employer_prospects
  where id = _prospect_id
  for update;

  if not found then
    raise exception 'The employer prospect was not found.' using errcode = 'P0002';
  end if;

  update public.employer_prospects
  set status = _status,
      internal_note = nullif(pg_catalog.btrim(coalesce(_internal_note, '')), ''),
      reviewed_by = v_actor,
      reviewed_at = now(),
      updated_at = now()
  where id = _prospect_id;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor,
    'employer_prospect.status_changed',
    'employer_prospect',
    _prospect_id,
    pg_catalog.jsonb_build_object('previous_status', v_previous_status, 'new_status', _status)
  );
end;
$$;

revoke all on function public.admin_list_employer_prospects() from public, anon, authenticated;
revoke all on function public.admin_update_employer_prospect(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_employer_prospects() to authenticated;
grant execute on function public.admin_update_employer_prospect(uuid, text, text) to authenticated;

-- Real-world prospect/contact rows are intentionally not seeded by this schema migration.

commit;
