begin;

create table if not exists public.candidate_job_email_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  consent_at timestamptz,
  consent_version text,
  withdrawn_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint candidate_job_email_preference_consent_check check (
    (
      enabled is true
      and consent_at is not null
      and consent_version is not null
      and pg_catalog.char_length(pg_catalog.btrim(consent_version)) between 1 and 64
      and withdrawn_at is null
    )
    or (
      enabled is false
      and (
        (consent_at is null and consent_version is null and withdrawn_at is null)
        or (
          consent_at is not null
          and consent_version is not null
          and pg_catalog.char_length(pg_catalog.btrim(consent_version)) between 1 and 64
          and withdrawn_at is not null
          and withdrawn_at >= consent_at
        )
      )
    )
  )
);

create table if not exists public.candidate_job_email_consent_events (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('enabled', 'disabled')),
  consent_version text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint candidate_job_email_event_version_check check (
    (event_type = 'enabled' and consent_version is not null
      and pg_catalog.char_length(pg_catalog.btrim(consent_version)) between 1 and 64)
    or (event_type = 'disabled')
  )
);

create index if not exists candidate_job_email_consent_events_user_created_idx
  on public.candidate_job_email_consent_events(user_id, created_at desc);

alter table public.candidate_job_email_preferences enable row level security;
alter table public.candidate_job_email_preferences force row level security;
alter table public.candidate_job_email_consent_events enable row level security;
alter table public.candidate_job_email_consent_events force row level security;

revoke all on table public.candidate_job_email_preferences from public, anon, authenticated;
revoke all on table public.candidate_job_email_consent_events from public, anon, authenticated;
grant all on table public.candidate_job_email_preferences to service_role;
grant all on table public.candidate_job_email_consent_events to service_role;

create or replace function public.get_my_candidate_job_email_preference()
returns table (
  enabled boolean,
  consent_at timestamptz,
  consent_version text,
  withdrawn_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or not exists (
    select 1
    from public.profiles p
    join public.candidate_profiles cp on cp.user_id = p.id
    where p.id = v_actor
      and p.status = 'active'
      and p.account_audience = 'candidate'
  ) then
    raise exception 'An active candidate workspace is required.'
      using errcode = '42501';
  end if;

  return query
  select
    coalesce(pref.enabled, false),
    pref.consent_at,
    pref.consent_version,
    pref.withdrawn_at
  from (select v_actor as user_id) actor
  left join public.candidate_job_email_preferences pref
    on pref.user_id = actor.user_id;
end;
$$;

create or replace function public.set_my_candidate_job_email_preference(_enabled boolean)
returns table (
  enabled boolean,
  consent_at timestamptz,
  consent_version text,
  withdrawn_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_previous public.candidate_job_email_preferences%rowtype;
  v_version constant text := 'candidate-job-announcements-v1';
  v_now timestamptz := pg_catalog.now();
begin
  if v_actor is null or _enabled is null or not exists (
    select 1
    from public.profiles p
    join public.candidate_profiles cp on cp.user_id = p.id
    where p.id = v_actor
      and p.status = 'active'
      and p.account_audience = 'candidate'
  ) then
    raise exception 'An active candidate workspace is required.'
      using errcode = '42501';
  end if;

  select * into v_previous
  from public.candidate_job_email_preferences
  where user_id = v_actor
  for update;

  if not found then
    if _enabled is true then
      insert into public.candidate_job_email_preferences (
        user_id, enabled, consent_at, consent_version, withdrawn_at
      ) values (
        v_actor, true, v_now, v_version, null
      );
      insert into public.candidate_job_email_consent_events(user_id, event_type, consent_version)
      values (v_actor, 'enabled', v_version);
    else
      insert into public.candidate_job_email_preferences (
        user_id, enabled, consent_at, consent_version, withdrawn_at
      ) values (
        v_actor, false, null, null, null
      );
    end if;
  elsif v_previous.enabled is distinct from _enabled then
    if _enabled is true then
      update public.candidate_job_email_preferences
      set enabled = true,
          consent_at = v_now,
          consent_version = v_version,
          withdrawn_at = null,
          updated_at = v_now
      where user_id = v_actor;
      insert into public.candidate_job_email_consent_events(user_id, event_type, consent_version)
      values (v_actor, 'enabled', v_version);
    else
      update public.candidate_job_email_preferences
      set enabled = false,
          withdrawn_at = v_now,
          updated_at = v_now
      where user_id = v_actor;
      insert into public.candidate_job_email_consent_events(user_id, event_type, consent_version)
      values (v_actor, 'disabled', v_previous.consent_version);
    end if;
  end if;

  return query
  select pref.enabled, pref.consent_at, pref.consent_version, pref.withdrawn_at
  from public.candidate_job_email_preferences pref
  where pref.user_id = v_actor;
end;
$$;

create or replace function public.list_candidate_job_announcement_recipients(
  _after uuid,
  _batch_size integer
)
returns table (
  user_id uuid,
  email text,
  display_name text,
  locale text,
  marketing_consent boolean,
  marketing_consent_at timestamptz,
  marketing_consent_version text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'The candidate job announcement worker role is required.'
      using errcode = '42501';
  end if;

  if _batch_size is null or _batch_size < 1 or _batch_size > 100 then
    raise exception 'The candidate job announcement batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  select
    p.id,
    u.email::text,
    p.display_name,
    p.locale,
    true,
    pref.consent_at,
    pref.consent_version
  from public.profiles p
  join public.candidate_profiles cp on cp.user_id = p.id
  join auth.users u on u.id = p.id
  join public.candidate_job_email_preferences pref on pref.user_id = p.id
  where p.status = 'active'
    and p.account_audience = 'candidate'
    and u.email is not null
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and pref.enabled is true
    and pref.consent_at is not null
    and pref.consent_version is not null
    and pref.withdrawn_at is null
    and (_after is null or p.id > _after)
    and not exists (
      select 1 from public.company_members cm
      where cm.user_id = p.id and cm.status = 'active'
    )
    and not exists (
      select 1 from public.email_engagement_optouts o
      where o.email = pg_catalog.lower(u.email)
    )
  order by p.id
  limit _batch_size;
end;
$$;

revoke all on function public.get_my_candidate_job_email_preference() from public, anon, authenticated;
grant execute on function public.get_my_candidate_job_email_preference() to authenticated;

revoke all on function public.set_my_candidate_job_email_preference(boolean) from public, anon, authenticated;
grant execute on function public.set_my_candidate_job_email_preference(boolean) to authenticated;

revoke all on function public.list_candidate_job_announcement_recipients(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.list_candidate_job_announcement_recipients(uuid, integer)
  to service_role;

commit;
