begin;

-- The selected account mode is the authority for public contact visibility.
-- A user may have both an active candidate workspace and employer company
-- memberships. When they sign in as a candidate, the candidate mode wins;
-- when they sign in as an employer, it does not grant public contact access.
create or replace function public.can_view_employer_contacts()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.profiles as actor_profile
      where actor_profile.id = (select auth.uid())
        and actor_profile.status = 'active'
        and actor_profile.account_audience = 'candidate'
    )
    and exists (
      select 1
      from public.candidate_profiles as candidate_profile
      where candidate_profile.user_id = (select auth.uid())
    );
$function$;

revoke all on function public.can_view_employer_contacts()
  from public, anon, authenticated, service_role;
grant execute on function public.can_view_employer_contacts()
  to authenticated;

commit;
