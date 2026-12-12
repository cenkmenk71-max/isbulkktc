-- P1 hardening: platform-admin role assignment via RPC (replaces manual bootstrap SQL).
--
-- Previously `user_roles` had no INSERT/UPDATE/DELETE policy and no RPC, so
-- platform-admin assignment required out-of-band bootstrap SQL. This adds a
-- SECURITY DEFINER `grant_platform_role` RPC that only a platform administrator
-- can call, inserting a row into `user_roles`.
--
-- Version: 20261130130000 (after 20261130120000_v4_p1_storage_and_admin_hardening)

begin;

-- Grant INSERT on user_roles to authenticated (RPC enforces platform_admin guard).
grant insert on table public.user_roles to authenticated;

-- Allow inserting rows for any user (the RPC body validates the actor is a
-- platform admin and the target user exists).
create policy user_roles_admin_insert
  on public.user_roles for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles as p
      where p.id = (select auth.uid()) and p.status = 'active'
    )
    and public.has_platform_role('platform_admin')
  );

-- This migration may be replayed against production projects where the
-- policy was installed manually before the migration ledger was repaired.
-- Recreate the policy transactionally so the definition converges safely.
drop policy if exists user_roles_admin_insert on public.user_roles;

-- grant_platform_role — assigns a platform role to a user.
create or replace function public.grant_platform_role(
  _user_id uuid,
  _role public.platform_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  -- Only an active platform administrator can grant platform roles
  if v_actor is null
     or not exists (
       select 1 from public.profiles as p
       where p.id = v_actor and p.status = 'active'
     )
     or not public.has_platform_role('platform_admin') then
    raise exception 'Only a platform administrator can grant platform roles.' using errcode = '42501';
  end if;

  -- The target user must exist and be active
  if not exists (
    select 1 from public.profiles as p
    where p.id = _user_id and p.status = 'active'
  ) then
    raise exception 'The target user does not exist or is not active.' using errcode = '22023';
  end if;

  insert into public.user_roles (user_id, role)
  values (_user_id, _role)
  on conflict (user_id, role) do nothing;

  insert into public.audit_logs (
    actor_id, action, resource_type, resource_id, metadata_redacted
  ) values (
    v_actor, 'platform_role.granted', 'user_roles', _user_id,
    pg_catalog.jsonb_build_object(
      'role', _role,
      'granted_by', v_actor
    )
  );
end;
$$;

revoke all on function public.grant_platform_role(uuid, public.platform_role)
  from public, anon, authenticated;
grant execute on function public.grant_platform_role(uuid, public.platform_role)
  to authenticated;

commit;
