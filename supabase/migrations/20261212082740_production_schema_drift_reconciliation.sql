-- Reconcile production schema objects whose original migration ledger
-- entries were missing, while preserving user data and existing authorization.
-- This migration is safe after the numbered migrations in this repository have
-- already been applied: policy recreation, metadata backfill and FAQ inserts
-- converge without deleting candidate files, applications, or company data.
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

-- Backfill only candidates whose entire resume list is still at the
-- default order. Reapplying this migration will not overwrite a candidate's
-- manually chosen order.
with candidates_to_backfill as (
  select candidate_id
  from public.resumes
  group by candidate_id
  having bool_and(display_order = 0)
),
ranked_resumes as (
  select
    r.id,
    row_number() over (
      partition by r.candidate_id
      order by r.created_at asc, r.id asc
    ) as rn
  from public.resumes as r
  join candidates_to_backfill as c using (candidate_id)
)
update public.resumes as r
set display_order = ranked.rn
from ranked_resumes as ranked
where r.id = ranked.id;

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

-- The policy may already exist on production even when its migration
-- ledger entry is missing. Remove it before recreating the reviewed definition.
drop policy if exists user_roles_admin_insert on public.user_roles;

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

-- Migration: Drop storage upload policy "Candidates may insert resumes under their own prefix"
-- This policy allowed any authenticated user to insert objects under any prefix,
-- bypassing the application's authorization layer which validates ownership,
-- file type, size, and signature before upload.
--
-- This migration is forward-only and idempotent: it uses DROP POLICY IF EXISTS
-- so it can be safely re-applied. It does not create a replacement policy,
-- does not modify storage.buckets or storage.objects rows, and leaves all
-- other buckets and policies untouched.

drop policy if exists "Candidates may insert resumes under their own prefix" on storage.objects;

create or replace function public.apply_to_job(
	_job_id uuid,
	_cover_letter text,
	_share_contact_email boolean,
	_resume_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_actor uuid := (select auth.uid());
	v_application_id uuid;
	v_event_id uuid;
	v_company_id uuid;
	v_email text;
	v_member record;
	v_resume_candidate_id uuid;
	v_resume_status text;
begin
	if v_actor is null
		 or not exists (
			 select 1 from public.profiles as p
			 where p.id = v_actor and p.status = 'active'
		 )
		 or not exists (
			 select 1 from public.candidate_profiles as cp
			 where cp.user_id = v_actor
		 ) then
		raise exception 'An active candidate profile is required.'
			using errcode = '42501';
	end if;

	if _cover_letter is null
		 or pg_catalog.char_length(_cover_letter) > 5000
		 or _share_contact_email is null then
		raise exception 'The application details are invalid.'
			using errcode = '22023';
	end if;

	if _resume_id is not null then
		select r.candidate_id, r.status
			into v_resume_candidate_id, v_resume_status
		from public.resumes as r
		where r.id = _resume_id;

		if not found then
			raise exception 'The requested resume does not exist.'
				using errcode = '22023';
		end if;

		if v_resume_candidate_id is distinct from v_actor then
			raise exception 'The resume does not belong to this candidate.'
				using errcode = '22023';
		end if;

		if v_resume_status not in ('uploaded', 'parsed') then
			raise exception 'The resume is not available for applications.'
				using errcode = '22023';
		end if;
	end if;

	select j.company_id into v_company_id
	from public.jobs as j
	join public.companies as c on c.id = j.company_id
	where j.id = _job_id
		and j.status = 'published'
		and j.published_at <= pg_catalog.now()
		and j.expires_at > pg_catalog.now()
		and c.verification_status = 'verified'
		and j.publication_source = 'platform';

	if v_company_id is null then
		raise exception 'The job is not open for applications.'
			using errcode = '22023';
	end if;

	insert into public.applications (job_id, candidate_id, cover_letter, resume_id)
	values (_job_id, v_actor, pg_catalog.btrim(_cover_letter), _resume_id)
	returning id into v_application_id;

	if _share_contact_email then
		select u.email into v_email
		from auth.users as u
		where u.id = v_actor and u.email_confirmed_at is not null;

		if v_email is null then
			raise exception 'A verified email address is required to share contact details.'
				using errcode = '22023';
		end if;

		insert into public.application_contact_shares (
			application_id, candidate_id, email
		) values (v_application_id, v_actor, v_email);
	end if;

	insert into public.application_events (
		application_id, event_type, actor_id, to_status
	) values (
		v_application_id, 'submitted', v_actor, 'submitted'
	)
	returning id into v_event_id;

	perform public.enqueue_application_notification(v_actor, v_event_id);

	for v_member in
		select cm.user_id
		from public.company_members as cm
		where cm.company_id = v_company_id
			and cm.status = 'active'
			and cm.membership_role in ('owner', 'recruiter')
	loop
		perform public.enqueue_application_notification(v_member.user_id, v_event_id);
	end loop;

	insert into public.audit_logs (
		actor_id, action, resource_type, resource_id, metadata_redacted
	) values (
		v_actor, 'application.submitted', 'application', v_application_id,
		pg_catalog.jsonb_build_object('job_id', _job_id)
	);

	return v_application_id;
end;
$$;

revoke all on function public.apply_to_job(uuid, text, boolean, uuid)
	from public, anon, authenticated;
grant execute on function public.apply_to_job(uuid, text, boolean, uuid)
	to authenticated;

revoke all on function public.delete_candidate_resume(uuid)
	from public, anon, authenticated;
revoke all on function public.update_resume_title(uuid, text)
	from public, anon, authenticated;
revoke all on function public.reorder_candidate_resumes(uuid[])
	from public, anon, authenticated;

-- Keep every persisted/user-facing locale field aligned with the seven
-- supported interface locales. Legal managed content deliberately remains
-- six-locale until the Hebrew legal documents have been genuinely translated.
begin;

alter table public.profiles
  drop constraint if exists profiles_locale_check;
alter table public.profiles
  add constraint profiles_locale_check
  check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he'));

alter table public.faq_entries
  drop constraint if exists faq_entries_locale_check;
alter table public.faq_entries
  add constraint faq_entries_locale_check
  check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he'));

alter table public.support_threads
  drop constraint if exists support_threads_locale_check;
alter table public.support_threads
  add constraint support_threads_locale_check
  check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he'));

alter table public.push_subscriptions
  drop constraint if exists push_subscriptions_locale_check;
alter table public.push_subscriptions
  add constraint push_subscriptions_locale_check
  check (locale in ('tr', 'en', 'ru', 'el', 'fa', 'de', 'he'));

-- Publish the Hebrew FAQ content in existing production projects too.
-- The seed file is used by local resets only; it is not run by production
-- deployments. Insert only missing questions so this migration is safe to retry.
insert into public.faq_entries (locale, question, answer, sort_order, is_published)
select 'he', seed.question, seed.answer, seed.sort_order, true
from (
  values
    (
      'מה זה İşBul KKTC?',
      'İşBul KKTC היא פלטפורמת משרות וקריירה שנבנתה עבור הרפובליקה הטורקית של צפון קפריסין. מחפשי עבודה מחפשים מודעות ומגישים מועמדות; מעסיקים מפרסמים משרות ומנהלים מועמדויות.',
      0
    ),
    (
      'אילו אזורים הפלטפורמה מכסה?',
      'הפלטפורמה מכסה את ששת המחוזות של צפון קפריסין: ניקוסיה, פמגוסטה, קירניה, מורפו, טריקומו ולפקה.',
      1
    ),
    (
      'האם פרסום משרה או הגשת מועמדות כרוכים בתשלום?',
      'חיפוש והגשת מועמדות חינם למחפשי עבודה. מעסיקים בוחנים חבילות משרות; התשלום לא נגבה באתר — פרטי IBAN והוראות תשלום משותפים באופן פרטי במייל או בווטסאפ לאחר דיון בחבילה.',
      2
    ),
    (
      'האם הרישומים במדריך החברות אומתו?',
      'מדריך החברות מאפשר חיפוש רישומים; רישום אינו פירושו ש-İşBul KKTC אימת את החברה.',
      3
    ),
    (
      'כיצד אוכל ליצור קשר עם İşBul KKTC?',
      'במייל (info@isbulkktc.com), טלפון או ווטסאפ. ערוצי התמיכה רשומים בתחתית האתר ובדף צור קשר.',
      4
    ),
    (
      'אילו שפות הפלטפורמה תומכת?',
      'הממשק זמין בשבע שפות: טורקית, אנגלית, רוסית, יוונית, פרסית, גרמנית ועברית.',
      5
    )
) as seed(question, answer, sort_order)
where not exists (
  select 1
  from public.faq_entries existing
  where existing.locale = 'he'
    and existing.question = seed.question
);

-- Several SECURITY DEFINER RPCs validate or normalise locales themselves.
-- Recreate the existing definitions with pg_get_functiondef() so every
-- guardrail, search_path, owner and existing EXECUTE grant is preserved; only
-- the locale allow-list is widened. Abort instead of silently skipping a
-- function whose expected six-locale guard has drifted.
do $migration$
declare
  v_signature regprocedure;
  v_definition text;
  v_updated text;
  v_old constant text := '(''tr'', ''en'', ''ru'', ''el'', ''fa'', ''de'')';
  v_new constant text := '(''tr'', ''en'', ''ru'', ''el'', ''fa'', ''de'', ''he'')';
begin
  for v_signature in
    select signatures.signature::regprocedure
    from unnest(array[
      'public.get_public_faq(text)',
      'public.handle_new_auth_user()',
      'public.admin_upsert_faq_entry(uuid, text, text, text, integer, boolean)',
      'public.submit_support_message(text, text, text, text, text)',
      'public.submit_feedback(text, text, text, integer, text, text)',
      'public.submit_sales_lead(text, text, text, text, text, integer, text, text)',
      'public.submit_sales_lead(text, text, text, text, text, integer, text, text, boolean)'
    ]) as signatures(signature)
  loop
    v_definition := pg_catalog.pg_get_functiondef(v_signature);
    v_updated := pg_catalog.replace(v_definition, v_old, v_new);

    if v_updated = v_definition
       and pg_catalog.strpos(v_definition, v_new) = 0 then
      raise exception
        'Expected six- or seven-locale allow-list was not found in function %',
        v_signature;
    end if;

    if v_updated <> v_definition then
      execute v_updated;
    end if;
  end loop;
end;
$migration$;

commit;
