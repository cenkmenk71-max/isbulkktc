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

    if v_updated = v_definition then
      raise exception
        'Expected six-locale allow-list was not found in function %',
        v_signature;
    end if;

    execute v_updated;
  end loop;
end;
$migration$;

commit;
