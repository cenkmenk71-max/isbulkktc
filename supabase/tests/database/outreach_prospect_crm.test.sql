begin;

select plan(23);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.outreach_prospects'::regclass),
  'prospects table has RLS enabled'
);
select ok(
  (select relforcerowsecurity from pg_class where oid = 'public.outreach_prospects'::regclass),
  'prospects table forces RLS'
);
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.outreach_prospect_sources'::regclass),
  'source evidence table forces RLS'
);
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.outreach_prospect_contacts'::regclass),
  'contact table forces RLS'
);
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.outreach_prospect_job_needs'::regclass),
  'job needs table forces RLS'
);
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.outreach_contact_permissions'::regclass),
  'permission evidence table forces RLS'
);

select ok(
  not has_table_privilege('anon', 'public.outreach_prospects', 'SELECT'),
  'anonymous users cannot read prospects'
);
select ok(
  not has_table_privilege('anon', 'public.outreach_prospect_sources', 'SELECT'),
  'anonymous users cannot read source provenance'
);
select ok(
  not has_table_privilege('anon', 'public.outreach_prospect_contacts', 'SELECT'),
  'anonymous users cannot read contacts'
);
select ok(
  has_table_privilege('authenticated', 'public.outreach_prospects', 'SELECT'),
  'authenticated role has table-level permission; RLS gates the rows'
);
select ok(
  has_table_privilege('authenticated', 'public.outreach_prospects', 'INSERT'),
  'authenticated has table-level INSERT but the platform_admin RLS policy controls row access'
);
select is(
  (select count(*)::integer from pg_policies
   where schemaname = 'public'
     and tablename in (
       'outreach_prospects',
       'outreach_prospect_sources',
       'outreach_prospect_contacts',
       'outreach_prospect_job_needs',
       'outreach_contact_permissions'
     )
     and policyname like '%_platform_admin_all'),
  5,
  'all five CRM tables have an explicit platform-admin RLS policy'
);
select ok(
  not has_table_privilege('authenticated', 'public.outreach_prospect_sources', 'UPDATE'),
  'source evidence is append-only for authenticated administrators'
);
select ok(
  not has_column_privilege('authenticated', 'public.outreach_prospect_contacts', 'value_original', 'UPDATE'),
  'original PDF contact values cannot be overwritten'
);
select ok(
  has_column_privilege('authenticated', 'public.outreach_prospect_contacts', 'verification_status', 'UPDATE'),
  'contact verification status can be updated without changing its source value'
);

select is(
  (select count(*)::integer from public.outreach_prospects
   where identity_key in (
     'narin-eatery', 'luna-chicken', 'mado-lefkosa-dereboyu', 'pidecy',
     'taskin-homes', 'kti-koop', 'anonymous-lefkosa-dereboyu-womenswear'
   )),
  7,
  'the PDF import contains six named companies and one anonymous employer'
);
select is(
  (select count(*)::integer from public.outreach_prospect_sources
   where source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'),
  9,
  'all nine PDF pages are tracked as source evidence'
);
select is(
  (select count(*)::integer
   from public.outreach_prospect_contacts c
   join public.outreach_prospect_sources s on s.id = c.source_id
   where s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'),
  5,
  'only five contact values visibly present in the PDF were imported'
);
select is(
  (select count(*)::integer
   from public.outreach_prospect_contacts c
   join public.outreach_prospects p on p.id=c.prospect_id
   join public.outreach_prospect_sources s on s.id = c.source_id
   where p.identity_key in ('mado-lefkosa-dereboyu','taskin-homes')
     and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'),
  0,
  'MADO and Taşkın Homes have no invented/fill-in contact values'
);
select is(
  (select c.contact_role from public.outreach_prospect_contacts c
   join public.outreach_prospects p on p.id=c.prospect_id
   join public.outreach_prospect_sources s on s.id=c.source_id
   where p.identity_key='anonymous-lefkosa-dereboyu-womenswear'
     and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'
     and s.page_number = 8),
  'intermediary',
  'the Münhal Kıbrıs phone is stored as an intermediary contact, not employer contact'
);
select is(
  (select count(*)::integer
   from public.outreach_contact_permissions op
   join public.outreach_prospect_contacts c on c.id=op.contact_id
   join public.outreach_prospect_sources s on s.id=c.source_id
   where op.permission_status <> 'not_established'
     and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'),
  0,
  'no marketing permission is inferred from PDF recruitment contacts'
);
select is(
  (select count(*)::integer
   from public.outreach_contact_permissions op
   join public.outreach_prospect_contacts c on c.id=op.contact_id
   join public.outreach_prospect_sources s on s.id=c.source_id
   where s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'),
  5,
  'each imported contact has an explicit not-established permission record'
);
select throws_ok(
  $pgassert$update public.outreach_contact_permissions as op
    set permission_status = 'confirmed',
        evidence_source_id = source_row.id,
        consent_text_version = 'vacancy-pdf-is-not-consent',
        consented_at = now()
    from public.outreach_prospect_contacts as contact_row
    join public.outreach_prospects as prospect_row
      on prospect_row.id = contact_row.prospect_id
    join public.outreach_prospect_sources as source_row
      on source_row.prospect_id = contact_row.prospect_id
     and source_row.page_number = 7
     and source_row.source_type = 'uploaded_pdf'
    where op.contact_id = contact_row.id
      and prospect_row.identity_key = 'kti-koop'$pgassert$,
  '23514',
  null,
  'a recruitment PDF cannot be used as marketing-consent evidence'
);

select * from finish();
rollback;
