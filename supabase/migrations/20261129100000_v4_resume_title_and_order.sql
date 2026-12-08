begin;

-- Allow candidates to give each CV a user-visible title and a display order
-- so they can manage multiple CVs in their Hesabim section.
alter table public.resumes
  add column if not exists title text
    check (char_length(title) between 1 and 255);

alter table public.resumes
  add column if not exists display_order integer not null default 0;

create index if not exists resumes_candidate_display_order_idx
  on public.resumes (candidate_id, display_order);

-- Backfill existing resumes with their filename as title and created_at order
-- as display order so current data is immediately usable.
update public.resumes as r
set title = r.original_filename
where r.title is null;

update public.resumes as r
set display_order = sub.rn
from (
  select id, row_number() over (partition by candidate_id order by created_at asc) as rn
  from public.resumes
) as sub
where r.id = sub.id;

create or replace function public.update_resume_title(
  _resume_id uuid,
  _title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
begin
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_id;

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  if char_length(_title) < 1 or char_length(_title) > 255 then
    raise exception 'Title must be between 1 and 255 characters.' using errcode = '22023';
  end if;

  update public.resumes
  set title = _title, updated_at = now()
  where id = _resume_id
    and candidate_id = auth.uid();

  if not found then
    raise exception 'Resume not found or you do not own this resume.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.delete_candidate_resume(
  _resume_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
begin
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_id;

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  delete from public.resumes where id = _resume_id;
end;
$$;

create or replace function public.reorder_candidate_resumes(
  _resume_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  i integer;
begin
  -- Verify all resumes belong to the caller
  select candidate_id into v_candidate_id
  from public.resumes
  where id = _resume_ids[1];

  if not found then
    raise exception 'The resume does not exist.' using errcode = '22023';
  end if;

  if v_candidate_id is distinct from auth.uid() then
    raise exception 'The resume does not belong to this candidate.' using errcode = '42501';
  end if;

  for i in 1..array_length(_resume_ids, 1) loop
    update public.resumes
    set display_order = i, updated_at = now()
    where id = _resume_ids[i] and candidate_id = v_candidate_id;
  end loop;
end;
$$;

revoke all on function public.update_resume_title(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_candidate_resume(uuid) from public, anon, authenticated;
revoke all on function public.reorder_candidate_resumes(uuid[]) from public, anon, authenticated;
grant execute on function public.update_resume_title(uuid, text) to authenticated;
grant execute on function public.delete_candidate_resume(uuid) to authenticated;
grant execute on function public.reorder_candidate_resumes(uuid[]) to authenticated;

commit;
