begin;

alter table public.profiles
  add column if not exists account_audience text
  check (account_audience is null or account_audience in ('candidate', 'employer'));

-- Existing company members are employers even if they also have a candidate
-- profile. Existing candidate profiles without an active employer membership
-- preserve candidate access. Accounts whose audience cannot be inferred remain
-- NULL until their next successful audience-specific sign-in.
update public.profiles as profile_row
set account_audience = 'employer'
where profile_row.account_audience is null
  and exists (
    select 1
    from public.company_members as membership
    where membership.user_id = profile_row.id
      and membership.status = 'active'
  );

update public.profiles as profile_row
set account_audience = 'candidate'
where profile_row.account_audience is null
  and exists (
    select 1
    from public.candidate_profiles as candidate_profile
    where candidate_profile.user_id = profile_row.id
  )
  and not exists (
    select 1
    from public.company_members as membership
    where membership.user_id = profile_row.id
      and membership.status = 'active'
  );

comment on column public.profiles.account_audience is
  'Server-maintained active account mode; not directly writable by authenticated clients.';

-- New password sign-ups carry the validated audience from the registration
-- action. The account mode is stored on profiles, not trusted from mutable
-- client-editable user metadata after account creation.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
  v_locale text;
  v_account_audience text;
begin
  v_display_name := pg_catalog.left(
    pg_catalog.btrim(
      pg_catalog.regexp_replace(
        coalesce(
          nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), ''),
          nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
          nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'name'), ''),
          pg_catalog.split_part(coalesce(new.email, ''), '@', 1)
        ),
        '[[:cntrl:]]',
        '',
        'g'
      )
    ),
    80
  );

  v_locale := case
    when new.raw_user_meta_data ->> 'locale' in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he')
      then new.raw_user_meta_data ->> 'locale'
    else 'tr'
  end;

  v_account_audience := case
    when new.raw_user_meta_data ->> 'account_audience' in ('candidate', 'employer')
      then new.raw_user_meta_data ->> 'account_audience'
    else null
  end;

  insert into public.profiles (id, display_name, locale, account_audience)
  values (
    new.id,
    case
      when pg_catalog.char_length(v_display_name) >= 2 then v_display_name
      else 'Aday'
    end,
    v_locale,
    v_account_audience
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user()
  from public, anon, authenticated;

-- Contact visibility is bound to the account mode selected at its last
-- successful sign-in. An active employer membership always overrides a
-- candidate mode, including legacy dual-profile accounts.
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
    )
    and not exists (
      select 1
      from public.company_members as employer_membership
      where employer_membership.user_id = (select auth.uid())
        and employer_membership.status = 'active'
    );
$function$;

revoke all on function public.can_view_employer_contacts()
  from public, anon, authenticated, service_role;
grant execute on function public.can_view_employer_contacts()
  to authenticated;

commit;
