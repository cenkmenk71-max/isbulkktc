begin;

-- Keep candidate CV ordering server-only. The caller must pass the authenticated
-- candidate ID obtained by the server action; this function revalidates the
-- complete owned CV set before changing any row, within one transaction.
create or replace function public.reorder_candidate_resumes_for_candidate(
  _candidate_id uuid,
  _resume_ids uuid[]
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_expected_count integer;
  v_distinct_count integer;
  v_updated_count integer;
begin
  if _candidate_id is null
     or _resume_ids is null
     or pg_catalog.cardinality(_resume_ids) = 0
     or pg_catalog.array_position(_resume_ids, null) is not null then
    raise exception 'Invalid CV order.'
      using errcode = '22023';
  end if;

  select pg_catalog.count(distinct requested.id)::integer
    into v_distinct_count
  from pg_catalog.unnest(_resume_ids) as requested(id);

  if v_distinct_count <> pg_catalog.cardinality(_resume_ids) then
    raise exception 'The CV order contains duplicate IDs.'
      using errcode = '22023';
  end if;

  -- Serialize reorder operations for this candidate.
  perform 1
  from public.profiles
  where id = _candidate_id
    and status = 'active'
  for update;

  if not found then
    raise exception 'The candidate does not exist or is inactive.'
      using errcode = '42501';
  end if;

  select pg_catalog.count(*)::integer
    into v_expected_count
  from public.resumes
  where candidate_id = _candidate_id;

  if v_expected_count <> pg_catalog.cardinality(_resume_ids) then
    raise exception 'The submitted CV list is incomplete.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(_resume_ids) as requested(id)
    left join public.resumes as resume_row
      on resume_row.id = requested.id
     and resume_row.candidate_id = _candidate_id
    where resume_row.id is null
  ) then
    raise exception 'One or more CVs do not belong to this candidate.'
      using errcode = '42501';
  end if;

  update public.resumes as resume_row
  set display_order = requested.ordinality::integer,
      updated_at = pg_catalog.now()
  from pg_catalog.unnest(_resume_ids) with ordinality
    as requested(id, ordinality)
  where resume_row.id = requested.id
    and resume_row.candidate_id = _candidate_id;

  get diagnostics v_updated_count = row_count;

  if v_updated_count <> pg_catalog.cardinality(_resume_ids) then
    raise exception 'The CV order could not be saved.'
      using errcode = '40001';
  end if;
end;
$$;

-- Explicitly remove the default public-schema function grants. Only the
-- trusted server action may invoke this function with its service-role client.
revoke all on function public.reorder_candidate_resumes_for_candidate(uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.reorder_candidate_resumes_for_candidate(uuid, uuid[])
  to service_role;

commit;
