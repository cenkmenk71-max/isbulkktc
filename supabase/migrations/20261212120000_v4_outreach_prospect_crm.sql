-- Private employer-prospect CRM for source-backed hiring signals.
-- Imported contacts are recruitment contacts, not marketing permission.
-- This migration deliberately does not insert rows into sales_leads or companies.

begin;

create table public.outreach_prospects (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique
    check (identity_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  prospect_type text not null
    check (prospect_type in ('company', 'anonymous_employer')),
  display_name text,
  description text not null default '',
  status text not null default 'needs_review'
    check (status in ('needs_review', 'researching', 'qualified', 'contacted', 'converted', 'archived')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_prospects_name_by_type check (
    (prospect_type = 'company' and nullif(btrim(display_name), '') is not null)
    or (prospect_type = 'anonymous_employer' and display_name is null)
  )
);

comment on table public.outreach_prospects is
  'Private CRM records for employer prospects. These are not registered companies or sales-lead consent records.';
comment on column public.outreach_prospects.status is
  'Administrative pipeline status only; it does not indicate a current/open vacancy or marketing eligibility.';

create table public.outreach_prospect_sources (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_type text not null check (source_type in ('uploaded_pdf', 'public_post', 'official_site', 'manual_note')),
  source_label text not null check (char_length(btrim(source_label)) between 1 and 200),
  source_file_name text,
  source_file_sha256 text,
  page_number integer,
  publisher_name text,
  source_excerpt text not null default '',
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint outreach_source_pdf_provenance check (
    (source_type <> 'uploaded_pdf')
    or (
      source_file_name is not null
      and source_file_sha256 is not null
      and source_file_sha256 ~ '^[0-9a-f]{64}
    )
  ),
  constraint outreach_source_page_positive check (page_number is null or page_number > 0),
  unique (prospect_id, source_type, source_file_sha256, page_number),
  unique (prospect_id, id)
);

comment on table public.outreach_prospect_sources is
  'Immutable source references (including file hash and page) supporting each CRM fact.';

create table public.outreach_prospect_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null,
  contact_kind text not null check (contact_kind in ('phone', 'email', 'website')),
  contact_role text not null check (contact_role in ('employer', 'intermediary', 'source')),
  contact_display_name text,
  contact_purpose text not null default 'recruitment_application'
    check (contact_purpose in ('recruitment_application', 'general_contact', 'unknown')),
  value_original text not null check (char_length(btrim(value_original)) between 3 and 320),
  normalized_value text not null check (char_length(btrim(normalized_value)) between 3 and 320),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'invalid', 'superseded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_contact_source_matches_prospect
    foreign key (prospect_id, source_id)
    references public.outreach_prospect_sources(prospect_id, id) on delete restrict,
  constraint outreach_contact_email_format check (
    contact_kind <> 'email'
    or value_original ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint outreach_contact_phone_digits check (
    contact_kind <> 'phone'
    or char_length(regexp_replace(value_original, '[^0-9]', '', 'g')) between 7 and 15
  ),
  unique (prospect_id, contact_kind, contact_role, normalized_value)
);

comment on column public.outreach_prospect_contacts.value_original is
  'Verbatim value as it appeared in the cited source. Never overwrite it with an external lookup.';
comment on column public.outreach_prospect_contacts.contact_role is
  'intermediary is not the employer contact; preserve that distinction in all UI and exports.';
comment on column public.outreach_prospect_contacts.contact_purpose is
  'A hiring/application contact does not establish permission for promotional messaging.';

create table public.outreach_prospect_job_needs (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null references public.outreach_prospect_sources(id) on delete restrict,
  position_title text not null check (char_length(btrim(position_title)) between 1 and 160),
  location_text text,
  employment_type text check (employment_type in ('full_time', 'part_time', 'temporary', 'unknown')),
  description text not null default '',
  deadline_local_text text,
  status text not null default 'needs_verification'
    check (status in ('needs_verification', 'open_confirmed', 'closed', 'filled', 'unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (prospect_id, source_id, position_title),
  constraint outreach_need_source_matches_prospect
    foreign key (prospect_id, source_id)
    references public.outreach_prospect_sources(prospect_id, id) on delete restrict
);

comment on table public.outreach_prospect_job_needs is
  'Source-backed hiring signals. Imported vacancies remain needs_verification until re-confirmed with the employer.';

create table public.outreach_contact_permissions (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null unique references public.outreach_prospect_contacts(id) on delete cascade,
  channel text not null check (channel in ('email', 'phone', 'sms')),
  purpose text not null default 'marketing' check (purpose = 'marketing'),
  permission_status text not null default 'not_established'
    check (permission_status in ('not_established', 'pending_confirmation', 'confirmed', 'withdrawn')),
  evidence_source_id uuid references public.outreach_prospect_sources(id) on delete restrict,
  consent_text_version text,
  consented_at timestamptz,
  withdrawn_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_permission_confirmation_evidence check (
    permission_status <> 'confirmed'
    or (
      evidence_source_id is not null
      and consent_text_version is not null
      and char_length(btrim(consent_text_version)) between 1 and 64
      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);

-- All CRM tables are private. Authenticated administrators get access only
-- after the database role predicate passes; no anonymous/API-public read.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'outreach_prospects',
    'outreach_prospect_sources',
    'outreach_prospect_contacts',
    'outreach_prospect_job_needs',
    'outreach_contact_permissions'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('alter table public.%I force row level security', table_name);
    execute format('revoke all on table public.%I from public, anon', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format('grant all on table public.%I to service_role', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.has_platform_role(''platform_admin''::public.platform_role)) with check (public.has_platform_role(''platform_admin''::public.platform_role))',
      table_name || '_platform_admin_all',
      table_name
    );
  end loop;
end;
$$;

-- Seed the latest user-provided PDF only. Its SHA-256 is recorded for audit;
-- page-specific source rows preserve duplicate pages and source attribution.
insert into public.outreach_prospects (identity_key, prospect_type, display_name, description)
values
  ('narin-eatery', 'company', 'Narin Eatery',
   'PDF’de asgari ücret ve yasal haklar, günlük bir öğün yemek, düzenli çalışma ve eğitim/gelişim imkânı belirtiliyor. Konaklama ve ulaşım belirtilmiyor. Ekip üyeleri gerektiğinde kasa, satış, servis ve operasyon işlerine destek olabilir.'),
  ('luna-chicken', 'company', 'Luna Chicken',
   'PDF’de Komi pozisyonu için ilan bulunuyor.'),
  ('mado-lefkosa-dereboyu', 'company', 'MADO Lefkoşa Dereboyu',
   'PDF’de Lefkoşa Dereboyu şubesi için paket servis elemanı arandığı belirtiliyor. PDF’de telefon veya e-posta görünmüyor.'),
  ('pidecy', 'company', 'PideCY',
   'PDF’de Girne’de Öğretmenevi yakınında, Milli Arşiv karşısında konum bilgisi yer alıyor.'),
  ('taskin-homes', 'company', 'Taşkın Homes',
   'PDF’de konut binalarında bakım/onarım işi için münhal duyurusu var. İlan metni kesik; iş tanımı ve iletişim bilgileri doğrulanmalı.'),
  ('kti-koop', 'company', 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)',
   'PDF’de sekreter pozisyonu için ilan, güncel CV talebi ve 22 Aralık 2026 saat 17:00 son başvuru zamanı yer alıyor.'),
  ('anonymous-lefkosa-dereboyu-womenswear', 'anonymous_employer', null,
   'PDF’de Lefkoşa Dereboyu’nda adı belirtilmeyen bir kadın giyim mağazası için tam zamanlı, tecrübeli kadın satış danışmanı arandığı belirtiliyor. İşverenin adı PDF’de yer almıyor; Münhal Kıbrıs ilan kaynağı/aracısıdır.')
on conflict (identity_key) do nothing;

-- One source row per relevant PDF page; the original document name and hash
-- are kept verbatim for provenance.
insert into public.outreach_prospect_sources (
  prospect_id, source_type, source_label, source_file_name, source_file_sha256,
  page_number, publisher_name, source_excerpt
)
select p.id, 'uploaded_pdf', 'Kullanıcının sağladığı güncel aday arayan firmalar PDF’i',
       'güncel aday arayan firmalar.pdf',
       '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f',
       v.page_number, v.publisher_name, v.source_excerpt
from (values
  ('narin-eatery', 1, null::text, 'Narin Eatery iş ilanı ve çalışma koşulları.'),
  ('narin-eatery', 2, null::text, 'Narin Eatery ilanının yinelenen görseli.'),
  ('luna-chicken', 3, null::text, 'Luna Chicken — Komi pozisyonu.'),
  ('mado-lefkosa-dereboyu', 4, 'KKTC İş ve Eleman Ar...', 'MADO Lefkoşa Dereboyu şubesi — paket servis elemanı. Telefon/e-posta görünmüyor.'),
  ('pidecy', 5, 'PideCY', 'Paketçi, temizlik personeli, kebap ustası ve fırıncı pozisyonları; Girne konum bilgisi.'),
  ('taskin-homes', 6, 'Taşkın Homes', 'Konut binalarında bakım/onarım için münhal; metin kesik ve iletişim görünmüyor.'),
  ('kti-koop', 7, 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)', 'Sekreter pozisyonu; güncel CV ve 22 Aralık 2026 17:00 son başvuru zamanı.'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'Münhal Kıbrıs', 'Adı belirtilmeyen Lefkoşa Dereboyu kadın giyim mağazası için tam zamanlı, tecrübeli kadın satış danışmanı ilanı; telefon aracı/kaynak iletişimidir.'),
  ('narin-eatery', 9, null::text, 'Narin Eatery Lefkoşa şubesi — Kasiyer / Ön Satış Sorumlusu, vardiyalı çalışma.')
) as v(identity_key, page_number, publisher_name, source_excerpt)
join public.outreach_prospects p on p.identity_key = v.identity_key
on conflict (prospect_id, source_type, source_file_sha256, page_number) do nothing;

-- Contact values are copied from the PDF only. Do not add contacts for pages
-- where none is visible. Page 8's phone belongs to the intermediary/source.
insert into public.outreach_prospect_contacts (
  prospect_id, source_id, contact_kind, contact_role, contact_display_name,
  contact_purpose, value_original, normalized_value, verification_status
)
select p.id, s.id, v.contact_kind, v.contact_role, v.contact_display_name,
       v.contact_purpose, v.value_original, v.normalized_value, 'unverified'
from (values
  ('narin-eatery', 1, 'phone', 'employer', null::text, 'recruitment_application',
   '0548 895 30 33', '05488953033'),
  ('luna-chicken', 3, 'phone', 'employer', null::text, 'recruitment_application',
   '0555 027 31 31', '05550273131'),
  ('pidecy', 5, 'phone', 'employer', null::text, 'recruitment_application',
   '+90 548 877 4141', '905488774141'),
  ('kti-koop', 7, 'email', 'employer', null::text, 'recruitment_application',
   'info@kti-koop.com', 'info@kti-koop.com'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'phone', 'intermediary', 'Münhal Kıbrıs',
   'recruitment_application', '0533 887 00 99', '05338870099')
) as v(identity_key, page_number, contact_kind, contact_role, contact_display_name,
        contact_purpose, value_original, normalized_value)
join public.outreach_prospects p on p.identity_key = v.identity_key
join public.outreach_prospect_sources s
  on s.prospect_id = p.id
 and s.source_type = 'uploaded_pdf'
 and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'
 and s.page_number = v.page_number
on conflict (prospect_id, contact_kind, contact_role, normalized_value) do nothing;

-- Hiring needs are leads for human follow-up, not a claim that the vacancy is
-- still open. The KTI-KOOP deadline stays as printed text: the PDF does not
-- declare a timezone, so no UTC instant is inferred.
insert into public.outreach_prospect_job_needs (
  prospect_id, source_id, position_title, location_text, employment_type,
  description, deadline_local_text, status
)
select p.id, s.id, v.position_title, v.location_text, v.employment_type,
       v.description, v.deadline_local_text, 'needs_verification'
from (values
  ('narin-eatery', 1, 'Ekip üyesi', 'Narin Eatery', 'unknown',
   'Ekip üyeleri gerektiğinde kasa, satış, servis ve operasyon işlerine destek olabilir. İlanda asgari ücret ve yasal haklar, günlük bir öğün yemek, düzenli çalışma ve eğitim/gelişim imkânı belirtiliyor; konaklama ve ulaşım belirtilmiyor.',
   null::text),
  ('narin-eatery', 9, 'Kasiyer / Ön Satış Sorumlusu', 'Lefkoşa şubesi', 'unknown',
   'PDF’de vardiyalı çalışma belirtiliyor.', null::text),
  ('luna-chicken', 3, 'Komi', null, 'unknown',
   'PDF’de pozisyon adı Komi olarak belirtiliyor.', null::text),
  ('mado-lefkosa-dereboyu', 4, 'Paket Servis Elemanı', 'Lefkoşa Dereboyu şubesi', 'unknown',
   'PDF’de MADO Lefkoşa Dereboyu şubesi için paket servis elemanı arandığı belirtiliyor.', null::text),
  ('pidecy', 5, 'Paketçi', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Temizlik Personeli', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Kebap Ustası', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Fırıncı', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('taskin-homes', 6, 'Bakım / Onarım Personeli', 'Konut binaları', 'unknown',
   'İlan metni kesik; bakım ve onarım işi için münhal olduğu görülüyor. Pozisyon kapsamı ve ayrıntılar teyit edilmeli.', null::text),
  ('kti-koop', 7, 'Sekreter', null, 'unknown',
   'Başvuru için güncel CV isteniyor.', '22 Aralık 2026, 17:00'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'Satış Danışmanı', 'Lefkoşa Dereboyu', 'full_time',
   'PDF’de tecrübeli kadın satış danışmanı arandığı belirtiliyor. Mağazanın/işverenin adı PDF’de yer almıyor.', null::text)
) as v(identity_key, page_number, position_title, location_text, employment_type,
        description, deadline_local_text)
join public.outreach_prospects p on p.identity_key = v.identity_key
join public.outreach_prospect_sources s
  on s.prospect_id = p.id
 and s.source_type = 'uploaded_pdf'
 and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'
 and s.page_number = v.page_number
on conflict (prospect_id, source_id, position_title) do nothing;

-- All imported contacts begin without promotional permission evidence.
insert into public.outreach_contact_permissions (
  contact_id, channel, purpose, permission_status, notes
)
select c.id,
       case c.contact_kind when 'email' then 'email' when 'phone' then 'phone' else 'email' end,
       'marketing',
       'not_established',
       'PDF’deki iletişim bilgisi işe alım/başvuru bağlamındadır; pazarlama izni kanıtı değildir.'
from public.outreach_prospect_contacts c
where c.prospect_id in (
  select id from public.outreach_prospects
  where identity_key in (
    'narin-eatery', 'luna-chicken', 'pidecy', 'kti-koop',
    'anonymous-lefkosa-dereboyu-womenswear'
  )
)
on conflict (contact_id) do nothing;

commit;

      and page_number is not null
      and page_number between 1 and 1000
    )
  ),
  constraint outreach_source_page_positive check (page_number is null or page_number > 0),
  unique (prospect_id, source_type, source_file_sha256, page_number)
);

comment on table public.outreach_prospect_sources is
  'Immutable source references (including file hash and page) supporting each CRM fact.';

create table public.outreach_prospect_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null references public.outreach_prospect_sources(id) on delete restrict,
  contact_kind text not null check (contact_kind in ('phone', 'email', 'website')),
  contact_role text not null check (contact_role in ('employer', 'intermediary', 'source')),
  contact_display_name text,
  contact_purpose text not null default 'recruitment_application'
    check (contact_purpose in ('recruitment_application', 'general_contact', 'unknown')),
  value_original text not null check (char_length(btrim(value_original)) between 3 and 320),
  normalized_value text not null check (char_length(btrim(normalized_value)) between 3 and 320),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'invalid', 'superseded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_contact_source_matches_prospect
    check (prospect_id is not null),
  constraint outreach_contact_email_format check (
    contact_kind <> 'email'
    or value_original ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint outreach_contact_phone_digits check (
    contact_kind <> 'phone'
    or char_length(regexp_replace(value_original, '[^0-9]', '', 'g')) between 7 and 15
  ),
  unique (prospect_id, contact_kind, contact_role, normalized_value)
);

comment on column public.outreach_prospect_contacts.value_original is
  'Verbatim value as it appeared in the cited source. Never overwrite it with an external lookup.';
comment on column public.outreach_prospect_contacts.contact_role is
  'intermediary is not the employer contact; preserve that distinction in all UI and exports.';
comment on column public.outreach_prospect_contacts.contact_purpose is
  'A hiring/application contact does not establish permission for promotional messaging.';

create table public.outreach_prospect_job_needs (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null references public.outreach_prospect_sources(id) on delete restrict,
  position_title text not null check (char_length(btrim(position_title)) between 1 and 160),
  location_text text,
  employment_type text check (employment_type in ('full_time', 'part_time', 'temporary', 'unknown')),
  description text not null default '',
  deadline_local_text text,
  status text not null default 'needs_verification'
    check (status in ('needs_verification', 'open_confirmed', 'closed', 'filled', 'unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (prospect_id, source_id, position_title)
);

comment on table public.outreach_prospect_job_needs is
  'Source-backed hiring signals. Imported vacancies remain needs_verification until re-confirmed with the employer.';

create table public.outreach_contact_permissions (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null unique references public.outreach_prospect_contacts(id) on delete cascade,
  channel text not null check (channel in ('email', 'phone', 'sms')),
  purpose text not null default 'marketing' check (purpose = 'marketing'),
  permission_status text not null default 'not_established'
    check (permission_status in ('not_established', 'pending_confirmation', 'confirmed', 'withdrawn')),
  evidence_source_id uuid references public.outreach_prospect_sources(id) on delete restrict,
  consent_text_version text,
  consented_at timestamptz,
  withdrawn_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_permission_confirmation_evidence check (
    permission_status <> 'confirmed'
    or (
      evidence_source_id is not null
      and consent_text_version is not null
      and char_length(btrim(consent_text_version)) between 1 and 64
      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);

-- All CRM tables are private. Authenticated administrators get access only
-- after the database role predicate passes; no anonymous/API-public read.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'outreach_prospects',
    'outreach_prospect_sources',
    'outreach_prospect_contacts',
    'outreach_prospect_job_needs',
    'outreach_contact_permissions'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('alter table public.%I force row level security', table_name);
    execute format('revoke all on table public.%I from public, anon', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format('grant all on table public.%I to service_role', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.has_platform_role(''platform_admin''::public.platform_role)) with check (public.has_platform_role(''platform_admin''::public.platform_role))',
      table_name || '_platform_admin_all',
      table_name
    );
  end loop;
end;
$$;

-- Seed the latest user-provided PDF only. Its SHA-256 is recorded for audit;
-- page-specific source rows preserve duplicate pages and source attribution.
insert into public.outreach_prospects (identity_key, prospect_type, display_name, description)
values
  ('narin-eatery', 'company', 'Narin Eatery',
   'PDF’de asgari ücret ve yasal haklar, günlük bir öğün yemek, düzenli çalışma ve eğitim/gelişim imkânı belirtiliyor. Konaklama ve ulaşım belirtilmiyor. Ekip üyeleri gerektiğinde kasa, satış, servis ve operasyon işlerine destek olabilir.'),
  ('luna-chicken', 'company', 'Luna Chicken',
   'PDF’de Komi pozisyonu için ilan bulunuyor.'),
  ('mado-lefkosa-dereboyu', 'company', 'MADO Lefkoşa Dereboyu',
   'PDF’de Lefkoşa Dereboyu şubesi için paket servis elemanı arandığı belirtiliyor. PDF’de telefon veya e-posta görünmüyor.'),
  ('pidecy', 'company', 'PideCY',
   'PDF’de Girne’de Öğretmenevi yakınında, Milli Arşiv karşısında konum bilgisi yer alıyor.'),
  ('taskin-homes', 'company', 'Taşkın Homes',
   'PDF’de konut binalarında bakım/onarım işi için münhal duyurusu var. İlan metni kesik; iş tanımı ve iletişim bilgileri doğrulanmalı.'),
  ('kti-koop', 'company', 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)',
   'PDF’de sekreter pozisyonu için ilan, güncel CV talebi ve 22 Aralık 2026 saat 17:00 son başvuru zamanı yer alıyor.'),
  ('anonymous-lefkosa-dereboyu-womenswear', 'anonymous_employer', null,
   'PDF’de Lefkoşa Dereboyu’nda adı belirtilmeyen bir kadın giyim mağazası için tam zamanlı, tecrübeli kadın satış danışmanı arandığı belirtiliyor. İşverenin adı PDF’de yer almıyor; Münhal Kıbrıs ilan kaynağı/aracısıdır.')
on conflict (identity_key) do nothing;

-- One source row per relevant PDF page; the original document name and hash
-- are kept verbatim for provenance.
insert into public.outreach_prospect_sources (
  prospect_id, source_type, source_label, source_file_name, source_file_sha256,
  page_number, publisher_name, source_excerpt
)
select p.id, 'uploaded_pdf', 'Kullanıcının sağladığı güncel aday arayan firmalar PDF’i',
       'güncel aday arayan firmalar.pdf',
       '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f',
       v.page_number, v.publisher_name, v.source_excerpt
from (values
  ('narin-eatery', 1, null::text, 'Narin Eatery iş ilanı ve çalışma koşulları.'),
  ('narin-eatery', 2, null::text, 'Narin Eatery ilanının yinelenen görseli.'),
  ('luna-chicken', 3, null::text, 'Luna Chicken — Komi pozisyonu.'),
  ('mado-lefkosa-dereboyu', 4, 'KKTC İş ve Eleman Ar...', 'MADO Lefkoşa Dereboyu şubesi — paket servis elemanı. Telefon/e-posta görünmüyor.'),
  ('pidecy', 5, 'PideCY', 'Paketçi, temizlik personeli, kebap ustası ve fırıncı pozisyonları; Girne konum bilgisi.'),
  ('taskin-homes', 6, 'Taşkın Homes', 'Konut binalarında bakım/onarım için münhal; metin kesik ve iletişim görünmüyor.'),
  ('kti-koop', 7, 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)', 'Sekreter pozisyonu; güncel CV ve 22 Aralık 2026 17:00 son başvuru zamanı.'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'Münhal Kıbrıs', 'Adı belirtilmeyen Lefkoşa Dereboyu kadın giyim mağazası için tam zamanlı, tecrübeli kadın satış danışmanı ilanı; telefon aracı/kaynak iletişimidir.'),
  ('narin-eatery', 9, null::text, 'Narin Eatery Lefkoşa şubesi — Kasiyer / Ön Satış Sorumlusu, vardiyalı çalışma.')
) as v(identity_key, page_number, publisher_name, source_excerpt)
join public.outreach_prospects p on p.identity_key = v.identity_key
on conflict (prospect_id, source_type, source_file_sha256, page_number) do nothing;

-- Contact values are copied from the PDF only. Do not add contacts for pages
-- where none is visible. Page 8's phone belongs to the intermediary/source.
insert into public.outreach_prospect_contacts (
  prospect_id, source_id, contact_kind, contact_role, contact_display_name,
  contact_purpose, value_original, normalized_value, verification_status
)
select p.id, s.id, v.contact_kind, v.contact_role, v.contact_display_name,
       v.contact_purpose, v.value_original, v.normalized_value, 'unverified'
from (values
  ('narin-eatery', 1, 'phone', 'employer', null::text, 'recruitment_application',
   '0548 895 30 33', '05488953033'),
  ('luna-chicken', 3, 'phone', 'employer', null::text, 'recruitment_application',
   '0555 027 31 31', '05550273131'),
  ('pidecy', 5, 'phone', 'employer', null::text, 'recruitment_application',
   '+90 548 877 4141', '905488774141'),
  ('kti-koop', 7, 'email', 'employer', null::text, 'recruitment_application',
   'info@kti-koop.com', 'info@kti-koop.com'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'phone', 'intermediary', 'Münhal Kıbrıs',
   'recruitment_application', '0533 887 00 99', '05338870099')
) as v(identity_key, page_number, contact_kind, contact_role, contact_display_name,
        contact_purpose, value_original, normalized_value)
join public.outreach_prospects p on p.identity_key = v.identity_key
join public.outreach_prospect_sources s
  on s.prospect_id = p.id
 and s.source_type = 'uploaded_pdf'
 and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'
 and s.page_number = v.page_number
on conflict (prospect_id, contact_kind, contact_role, normalized_value) do nothing;

-- Hiring needs are leads for human follow-up, not a claim that the vacancy is
-- still open. The KTI-KOOP deadline stays as printed text: the PDF does not
-- declare a timezone, so no UTC instant is inferred.
insert into public.outreach_prospect_job_needs (
  prospect_id, source_id, position_title, location_text, employment_type,
  description, deadline_local_text, status
)
select p.id, s.id, v.position_title, v.location_text, v.employment_type,
       v.description, v.deadline_local_text, 'needs_verification'
from (values
  ('narin-eatery', 1, 'Ekip üyesi', 'Narin Eatery', 'unknown',
   'Ekip üyeleri gerektiğinde kasa, satış, servis ve operasyon işlerine destek olabilir. İlanda asgari ücret ve yasal haklar, günlük bir öğün yemek, düzenli çalışma ve eğitim/gelişim imkânı belirtiliyor; konaklama ve ulaşım belirtilmiyor.',
   null::text),
  ('narin-eatery', 9, 'Kasiyer / Ön Satış Sorumlusu', 'Lefkoşa şubesi', 'unknown',
   'PDF’de vardiyalı çalışma belirtiliyor.', null::text),
  ('luna-chicken', 3, 'Komi', null, 'unknown',
   'PDF’de pozisyon adı Komi olarak belirtiliyor.', null::text),
  ('mado-lefkosa-dereboyu', 4, 'Paket Servis Elemanı', 'Lefkoşa Dereboyu şubesi', 'unknown',
   'PDF’de MADO Lefkoşa Dereboyu şubesi için paket servis elemanı arandığı belirtiliyor.', null::text),
  ('pidecy', 5, 'Paketçi', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Temizlik Personeli', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Kebap Ustası', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('pidecy', 5, 'Fırıncı', 'Girne — Öğretmenevi yakını, Milli Arşiv karşısı', 'unknown', '', null::text),
  ('taskin-homes', 6, 'Bakım / Onarım Personeli', 'Konut binaları', 'unknown',
   'İlan metni kesik; bakım ve onarım işi için münhal olduğu görülüyor. Pozisyon kapsamı ve ayrıntılar teyit edilmeli.', null::text),
  ('kti-koop', 7, 'Sekreter', null, 'unknown',
   'Başvuru için güncel CV isteniyor.', '22 Aralık 2026, 17:00'),
  ('anonymous-lefkosa-dereboyu-womenswear', 8, 'Satış Danışmanı', 'Lefkoşa Dereboyu', 'full_time',
   'PDF’de tecrübeli kadın satış danışmanı arandığı belirtiliyor. Mağazanın/işverenin adı PDF’de yer almıyor.', null::text)
) as v(identity_key, page_number, position_title, location_text, employment_type,
        description, deadline_local_text)
join public.outreach_prospects p on p.identity_key = v.identity_key
join public.outreach_prospect_sources s
  on s.prospect_id = p.id
 and s.source_type = 'uploaded_pdf'
 and s.source_file_sha256 = '475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f'
 and s.page_number = v.page_number
on conflict (prospect_id, source_id, position_title) do nothing;

-- All imported contacts begin without promotional permission evidence.
insert into public.outreach_contact_permissions (
  contact_id, channel, purpose, permission_status, notes
)
select c.id,
       case c.contact_kind when 'email' then 'email' when 'phone' then 'phone' else 'email' end,
       'marketing',
       'not_established',
       'PDF’deki iletişim bilgisi işe alım/başvuru bağlamındadır; pazarlama izni kanıtı değildir.'
from public.outreach_prospect_contacts c
where c.prospect_id in (
  select id from public.outreach_prospects
  where identity_key in (
    'narin-eatery', 'luna-chicken', 'pidecy', 'kti-koop',
    'anonymous-lefkosa-dereboyu-womenswear'
  )
)
on conflict (contact_id) do nothing;

commit;
