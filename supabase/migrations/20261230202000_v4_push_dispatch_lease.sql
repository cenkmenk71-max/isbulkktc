-- Web Push dispatch needs a durable lease, not only a row lock.
--
-- claim_application_push_notifications() returns before the network delivery
-- begins, so its FOR UPDATE lock is released at transaction end. Without a
-- persisted lease, a second scheduler can immediately claim the same row while
-- the first worker is still sending it. The e-mail outbox already uses this
-- claimed_at + SKIP LOCKED pattern.
--
-- Keep the lease longer than the maximum scheduled Worker wall time (15 min)
-- and the Vercel route maxDuration (60 sec). A crashed Worker is retried after
-- the lease expires; normal completion or a retryable lookup failure releases
-- the lease immediately via finish_application_push_notification().

alter table public.notifications
  add column if not exists push_claimed_at timestamptz;

create index if not exists notifications_push_claimable_idx
  on public.notifications (push_claimed_at, created_at)
  where push_sent_at is null
    and push_attempt_count < 5;

create or replace function public.claim_application_push_notifications(
  _batch_size integer default 20
)
returns table (
  notification_id uuid,
  user_id uuid,
  event_type text,
  job_title text,
  application_status text,
  application_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'The push worker role is required.'
      using errcode = '42501';
  end if;

  if _batch_size not between 1 and 100 then
    raise exception 'The push batch size is invalid.'
      using errcode = '22023';
  end if;

  return query
  with selected as (
    select n.id
    from public.notifications as n
    join public.profiles as p on p.id = n.user_id and p.status = 'active'
    where n.push_sent_at is null
      and n.push_attempt_count < 5
      and (
        n.push_claimed_at is null
        or n.push_claimed_at < pg_catalog.now() - interval '20 minutes'
      )
    order by n.created_at
    limit _batch_size
    for update of n skip locked
  ),
  claimed as (
    update public.notifications as n
    set push_claimed_at = pg_catalog.now(),
        push_attempt_count = n.push_attempt_count + 1
    from selected
    where n.id = selected.id
    returning n.id, n.user_id, n.application_event_id
  )
  select
    claimed.id,
    claimed.user_id,
    e.event_type,
    j.title,
    e.to_status,
    e.application_id
  from claimed
  join public.application_events as e on e.id = claimed.application_event_id
  join public.applications as a on a.id = e.application_id
  join public.jobs as j on j.id = a.job_id;
end;
$$;

revoke all on function public.claim_application_push_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_application_push_notifications(integer)
  to service_role;

create or replace function public.finish_application_push_notification(
  _notification_id uuid,
  _delivered boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'The push worker role is required.'
      using errcode = '42501';
  end if;

  update public.notifications
  set push_sent_at = case
        when _delivered then pg_catalog.now()
        else push_sent_at
      end,
      push_claimed_at = null
  where id = _notification_id;
end;
$$;

revoke all on function public.finish_application_push_notification(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.finish_application_push_notification(uuid, boolean)
  to service_role;
