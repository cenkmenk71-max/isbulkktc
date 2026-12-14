begin;
create table public.employer_prospects (
 source_key text primary key check (source_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(source_key)<=100),
 organization_name text not null check (char_length(btrim(organization_name)) between 2 and 160),
 record_kind text not null check (record_kind in ('direct_employer','recruitment_channel')),
 location text check (location is null or char_length(location)<=240),
 role_title text check (role_title is null or char_length(role_title)<=160),
 role_details text check (role_details is null or char_length(role_details)<=2000),
 phone text check (phone is null or char_length(phone) between 4 and 40),
 email text check (email is null or (char_length(email) between 3 and 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')),
 source_document text not null default 'source not recorded',
 source_pages integer[] not null check (cardinality(source_pages) between 1 and 9 and source_pages <@ array[1,2,3,4,5,6,7,8,9]::integer[]),
 source_excerpt text not null check (char_length(source_excerpt) between 1 and 2000),
 status text not null default 'new' check (status in ('new','contacted','qualified','converted','not_interested','closed')),
 review_note text check (review_note is null or char_length(review_note)<=1000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid references auth.users(id) on delete set null,
 updated_by uuid references auth.users(id) on delete set null
);
create index employer_prospects_status_created_idx on public.employer_prospects(status,created_at desc);
create index employer_prospects_name_idx on public.employer_prospects(lower(organization_name));
create index employer_prospects_created_by_idx on public.employer_prospects(created_by);
create index employer_prospects_updated_by_idx on public.employer_prospects(updated_by);
create table public.employer_prospect_events (
 id uuid primary key default gen_random_uuid(),
 source_key text not null references public.employer_prospects(source_key) on delete restrict,
 actor_id uuid references auth.users(id) on delete set null,
 event_type text not null check(event_type in ('status_changed','note_updated')),
 previous_status text, new_status text,
 note text check(note is null or char_length(note)<=1000),
 created_at timestamptz not null default now()
);
create index employer_prospect_events_key_created_idx on public.employer_prospect_events(source_key,created_at desc);
create index employer_prospect_events_actor_id_idx on public.employer_prospect_events(actor_id);
alter table public.employer_prospects enable row level security;
alter table public.employer_prospect_events enable row level security;
revoke all on table public.employer_prospects, public.employer_prospect_events from public, anon, authenticated;

-- Real-world prospect/contact rows are not seeded by this schema migration.

create or replace function public.admin_list_employer_prospects()
returns setof public.employer_prospects language plpgsql stable security definer set search_path='' as $$
begin
 if not public.has_platform_role('platform_admin') then raise exception 'An active, MFA-verified platform administrator is required.' using errcode='42501'; end if;
 return query select * from public.employer_prospects order by case status when 'new' then 0 when 'contacted' then 1 when 'qualified' then 2 when 'converted' then 3 when 'not_interested' then 4 else 5 end,created_at desc,organization_name;
end; $$;
create or replace function public.admin_update_employer_prospect(_source_key text,_status text,_review_note text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_actor uuid := (select auth.uid()); v_previous text; v_note text := nullif(pg_catalog.btrim(coalesce(_review_note,'')),'');
begin
 if v_actor is null or not public.has_platform_role('platform_admin') then raise exception 'An active, MFA-verified platform administrator is required.' using errcode='42501'; end if;
 if _status not in ('new','contacted','qualified','converted','not_interested','closed') or _source_key is null or char_length(_source_key)>100 or (_review_note is not null and char_length(_review_note)>1000) then raise exception 'The employer prospect update is invalid.' using errcode='22023'; end if;
 select status into v_previous from public.employer_prospects where source_key=_source_key for update;
 if not found then raise exception 'Employer prospect not found.' using errcode='22023'; end if;
 update public.employer_prospects set status=_status,review_note=v_note,updated_at=now(),updated_by=v_actor where source_key=_source_key;
 insert into public.employer_prospect_events(source_key,actor_id,event_type,previous_status,new_status,note)
 values(_source_key,v_actor,case when v_previous is distinct from _status then 'status_changed' else 'note_updated' end,v_previous,_status,v_note);
 return true;
end; $$;
revoke all on function public.admin_list_employer_prospects() from public,anon,authenticated;
revoke all on function public.admin_update_employer_prospect(text,text,text) from public,anon,authenticated;
grant execute on function public.admin_list_employer_prospects() to authenticated;
grant execute on function public.admin_update_employer_prospect(text,text,text) to authenticated;
commit;