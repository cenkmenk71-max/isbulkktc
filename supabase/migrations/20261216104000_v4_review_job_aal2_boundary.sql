begin;

create or replace function public.review_job(
  _job_id uuid,
  _decision text,
  _review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_assurance_level text := (select auth.jwt() ->> 'aal');
begin
  if v_actor is null
     or coalesce(v_assurance_level, '') <> 'aal2'
     or not exists (
       select 1
       from public.profiles as p
       where p.id = v_actor
         and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'An active platform administrator with AAL2 is required.'
      using errcode = '42501';
  end if;

  if _decision is null
     or _decision not in ('approved', 'rejected')
     or (_review_note is not null and pg_catalog.char_length(_review_note) > 1000)
     or (
       _decision = 'rejected'
       and pg_catalog.btrim(coalesce(_review_note, '')) = ''
     ) then
    raise exception 'The moderation decision or review note is invalid.'
      using errcode = '22023';
  end if;

  update public.jobs
  set status = _decision,
      moderation_note = nullif(pg_catalog.btrim(_review_note), ''),
      reviewed_by = v_actor,
      reviewed_at = pg_catalog.now()
  where id = _job_id
    and status = 'pending_review';

  if not found then
    raise exception 'Only pending jobs can be reviewed.'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata_redacted
  )
  values (
    v_actor,
    'job.moderated',
    'job',
    _job_id,
    pg_catalog.jsonb_build_object('decision', _decision)
  );
end;
$$;

revoke all on function public.review_job(uuid, text, text) from public, anon;
grant execute on function public.review_job(uuid, text, text) to authenticated, service_role;

commit;
