-- Private, admin-managed employer prospect pipeline sourced from the supplied
-- "güncel aday arayan firmalar.pdf". These are leads, not verified companies or
-- published jobs. Source contact details are preserved verbatim.
begin;

create table public.company_prospects (
  id uuid primary key default gen_random_uuid(),
  company_name text not null
    check (char_length(company_name) between 2 and 160 and company_name = btrim(company_name)),
  record_type text not null default 'employer'
    check (record_type in ('employer', 'recruitment_channel')),
  branch_name text
    check (branch_name is null or char_length(branch_name) between 1 and 160),
  location text
    check (location is null or char_length(location) between 1 and 240),
  positions text[] not null default '{}'
    check (cardinality(positions) <= 20 and array_position(positions, null) is null),
  contact_phone_source text
    check (contact_phone_source is null or char_length(contact_phone_source) between 4 and 80),
  contact_email_source text
    check (contact_email_source is null or (
      char_length(contact_email_source) between 3 and 254
      and contact_email_source ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    )),
  contact_phone_verified text
    check (contact_phone_verified is null or char_length(contact_phone_verified) between 4 and 80),
  contact_email_verified text
    check (contact_email_verified is null or (
      char_length(contact_email_verified) between 3 and 254
      and contact_email_verified ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    )),
  source_document text not null
    check (char_length(source_document) between 1 and 240),
  source_pages smallint[] not null
    check (cardinality(source_pages) between 1 and 9
      and array_position(source_pages, null) is null
      and source_pages <@ array[1,2,3,4,5,6,7,8,9]::smallint[]),
  source_notes text
    check (source_notes is null or char_length(source_notes) <= 2000),
  status text not null default 'new'
    check (status in ('new', 'researching', 'contacted', 'qualified', 'converted', 'not_interested', 'archived')),
  internal_notes text
    check (internal_notes is null or char_length(internal_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_prospects_contact_required
    check (contact_phone_source is not null or contact_email_source is not null
      or contact_phone_verified is not null or contact_email_verified is not null
      or status in ('new', 'researching', 'archived'))
);

create unique index company_prospects_identity_unique
  on public.company_prospects (
    lower(company_name),
    coalesce(lower(branch_name), ''),
    coalesce(lower(location), '')
  );
create index company_prospects_status_created_idx
  on public.company_prospects (status, created_at desc);
create index company_prospects_name_search_idx
  on public.company_prospects using gin (to_tsvector('simple', company_name));

alter table public.company_prospects enable row level security;
revoke all on table public.company_prospects from public, anon, authenticated;
grant select, insert, update, delete on table public.company_prospects to authenticated;

create policy company_prospects_admin_select
  on public.company_prospects for select to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active')
  );
create policy company_prospects_admin_insert
  on public.company_prospects for insert to authenticated
  with check (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active')
  );
create policy company_prospects_admin_update
  on public.company_prospects for update to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active')
  )
  with check (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active')
  );
create policy company_prospects_admin_delete
  on public.company_prospects for delete to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active')
  );

create trigger company_prospects_set_updated_at
  before update on public.company_prospects
  for each row execute function public.set_updated_at();

comment on table public.company_prospects is
  'Private employer prospect pipeline. Not a verified company directory and not public job content.';
comment on column public.company_prospects.contact_phone_source is
  'Phone copied verbatim from the source document; do not silently replace with web-discovered numbers.';
comment on column public.company_prospects.contact_phone_verified is
  'Separately researched and verified phone; never overwrite the source phone.';
comment on column public.company_prospects.source_pages is
  'One-based page numbers in the source PDF supporting this prospect.';

insert into public.company_prospects (
  company_name, record_type, branch_name, location, positions,
  contact_phone_source, contact_email_source, contact_phone_verified,
  contact_email_verified, source_document, source_pages, source_notes, status
) values
  ('Narin Eatery', 'employer', 'Lefkoşa Şubesi', 'Lefkoşa',
    array['Kasiyer / Ön Satış Sorumlusu'], '0548 895 30 33', null, null, null,
    'güncel aday arayan firmalar.pdf', array[1,2,9]::smallint[],
    'Sayfa 1-2 aynı paylaşımın tekrarıdır. Sayfa 9 ikinci paylaşım olup pozisyonu açıkça Kasiyer / Ön Satış Sorumlusu olarak belirtir. İlk paylaşımda ekip üyelerinin kasa, satış, servis ve operasyon süreçlerinde destekleştiği yazılıdır. İlan metninde lojman ve ulaşım desteği olmadığı, günde bir öğün yemek, asgari ücret ve yasal haklar, eğitim ve gelişim fırsatları bulunduğu belirtilir.',
    'new'),
  ('Luna Chicken', 'employer', null, null,
    array['Komi'], '0555 027 31 31', null, null, null,
    'güncel aday arayan firmalar.pdf', array[3]::smallint[],
    'Görselde açıkça Komi pozisyonu ve Luna Chicken adı yer alır.', 'new'),
  ('MADO', 'employer', 'Lefkoşa Dereboyu Şubesi', 'Lefkoşa – Dereboyu',
    array['Paket Servis Elemanı'], null, null, null, null,
    'güncel aday arayan firmalar.pdf', array[4]::smallint[],
    'İlan görseli Lefkoşa Dereboyu şubesini ve paket servis elemanı pozisyonunu açıkça belirtir. Motor ehliyeti ve esnek çalışma saatleri aranır; KKTC vatandaşı olmak avantaj olarak belirtilir. Kaynak PDF üzerinde telefon numarası görünmüyor; harici bulunan numaralar kaynak telefon alanına yazılmamıştır.',
    'new'),
  ('PideCY', 'employer', 'Girne Şubesi', 'Girne – Öğretmenevi yakını, Milli Arşiv karşısı',
    array['Paketçi', 'Temizlik Personeli', 'Kebap Ustası', 'Fırıncı'], '+90 548 877 4141', null, null, null,
    'güncel aday arayan firmalar.pdf', array[5]::smallint[],
    'Görselde dört pozisyon, Girne konumu ve iletişim numarası yer alır. Deneyimli veya öğrenmeye istekli, sorumluluk sahibi ve yoğun tempoya uyum sağlayabilen adaylar aranır.', 'new'),
  ('Taşkın Homes', 'employer', null, null,
    array['Konut tipi yapıların bakım ve onarım personeli'], null, null, null, null,
    'güncel aday arayan firmalar.pdf', array[6]::smallint[],
    'Görselde bakım ve onarım alanında istihdam ifadesi vardır; ekran görüntüsünde pozisyonun devamı ve iletişim bilgisi görünmüyor. Harici kaynaklardan bulunan telefon PDF kaynağıymış gibi kaydedilmemiştir.',
    'researching'),
  ('Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)', 'employer', null, null,
    array['Sekreter'], null, 'info@kti-koop.com', null, null,
    'güncel aday arayan firmalar.pdf', array[7]::smallint[],
    'Özgür Gazete paylaşımındaki ilan görselinde sekreter pozisyonu ve info@kti-koop.com e-posta adresi yer alır. Başvurular için son tarih 22 Aralık 2026 saat 17.00 olarak belirtilmiştir.', 'new'),
  ('Münhal Kıbrıs', 'recruitment_channel', null, 'Lefkoşa – Dereboyu',
    array['Bayan Satış Danışmanı'], '0533 887 00 99', null, null, null,
    'güncel aday arayan firmalar.pdf', array[8]::smallint[],
    'Görselde Lefkoşa Dereboyu mağazasında tam zamanlı satış danışmanı arandığı; Nebim programı bilgisi, tekstil veya benzeri sektörlerde en az iki yıl satış deneyimi, güçlü iletişim ve tam zamanlı çalışma gibi nitelikler belirtildiği görülür. Bu kayıt işverenin adı değil, ilanı yayımlayan Münhal Kıbrıs kanalı olabilir; işveren eşleştirmesi ayrıca doğrulanmalıdır.',
    'researching')
on conflict (
  lower(company_name),
  (coalesce(lower(branch_name), '')),
  (coalesce(lower(location), ''))
) do nothing;

commit;

    )),
  source_document text not null
    check (char_length(source_document) between 1 and 240),
  source_pages smallint[] not null
    check (cardinality(source_pages) between 1 and 9
      and array_position(source_pages, null) is null
      and source_pages <@ array[1,2,3,4,5,6,7,8,9]::smallint[]),
  source_notes text
    check (source_notes is null or char_length(source_notes) <= 2000),
  status text not null default 'new'
    check (status in ('new', 'researching', 'contacted', 'qualified', 'converted', 'not_interested', 'archived')),
  internal_notes text
    check (internal_notes is null or char_length(internal_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_prospects_contact_required
    check (contact_phone_source is not null or contact_email_source is not null
      or status in ('new', 'researching', 'archived'))
);

create unique index company_prospects_identity_unique
  on public.company_prospects (
    lower(company_name),
    coalesce(lower(branch_name), ''),
    coalesce(lower(location), '')
  );

create index company_prospects_status_created_idx
  on public.company_prospects (status, created_at desc);

create index company_prospects_name_search_idx
  on public.company_prospects using gin (to_tsvector('simple', company_name));

alter table public.company_prospects enable row level security;
revoke all on table public.company_prospects from public, anon, authenticated;
grant select, insert, update, delete on table public.company_prospects to authenticated;

create policy company_prospects_admin_select
  on public.company_prospects for select to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active'
    )
  );

create policy company_prospects_admin_insert
  on public.company_prospects for insert to authenticated
  with check (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active'
    )
  );

create policy company_prospects_admin_update
  on public.company_prospects for update to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active'
    )
  )
  with check (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active'
    )
  );

create policy company_prospects_admin_delete
  on public.company_prospects for delete to authenticated
  using (
    public.has_platform_role('platform_admin')
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.profiles actor
      where actor.id = (select auth.uid()) and actor.status = 'active'
    )
  );

create trigger company_prospects_set_updated_at
  before update on public.company_prospects
  for each row execute function public.set_updated_at();

comment on table public.company_prospects is
  'Private employer prospect pipeline. Not a verified company directory and not public job content.';
comment on column public.company_prospects.contact_phone_source is
  'Phone copied verbatim from the source document; do not silently replace with web-discovered numbers.';
comment on column public.company_prospects.source_pages is
  'One-based page numbers in the source PDF supporting this prospect.';

insert into public.company_prospects (
  company_name, branch_name, location, positions, contact_phone_source,
  contact_email_source, source_document, source_pages, source_notes, status
) values
  (
    'Narin Eatery', 'Lefkoşa Şubesi', 'Lefkoşa',
    array['Kasiyer / Ön Satış Sorumlusu'],
    '0548 895 30 33', null,
    'güncel aday arayan firmalar.pdf', array[1,2,9]::smallint[],
    'Sayfa 1-2 aynı paylaşımın tekrarıdır. Sayfa 9 ikinci paylaşım olup pozisyonu açıkça Kasiyer / Ön Satış Sorumlusu olarak belirtir. İlk paylaşımda ekip üyelerinin kasa, satış, servis ve operasyon süreçlerinde destekleştiği yazılıdır. İlan metninde lojman ve ulaşım desteği olmadığı, günde bir öğün yemek, asgari ücret ve yasal haklar, eğitim ve gelişim fırsatları bulunduğu belirtilir.',
    'new'
  ),
  (
    'Luna Chicken', null, null,
    array['Komi'],
    '0555 027 31 31', null,
    'güncel aday arayan firmalar.pdf', array[3]::smallint[],
    'Görselde açıkça Komi pozisyonu ve Luna Chicken adı yer alır.',
    'new'
  ),
  (
    'MADO', 'Lefkoşa Dereboyu Şubesi', 'Lefkoşa – Dereboyu',
    array['Paket Servis Elemanı'],
    null, null,
    'güncel aday arayan firmalar.pdf', array[4]::smallint[],
    'İlan görseli Lefkoşa Dereboyu şubesini ve paket servis elemanı pozisyonunu açıkça belirtir. Kaynak PDF üzerinde telefon numarası görünmüyor; harici bulunan numaralar kaynak telefon alanına yazılmamıştır.',
    'new'
  ),
  (
    'PideCY', 'Girne Şubesi', 'Girne – Öğretmenevi yakını, Milli Arşiv karşısı',
    array['Paketçi', 'Temizlik Personeli', 'Kebap Ustası', 'Fırıncı'],
    '+90 548 877 4141', null,
    'güncel aday arayan firmalar.pdf', array[5]::smallint[],
    'Görselde dört pozisyon, Girne konumu ve iletişim numarası yer alır.',
    'new'
  ),
  (
    'Taşkın Homes', null, null,
    array['Konut tipi yapıların bakım ve onarım personeli'],
    null, null,
    'güncel aday arayan firmalar.pdf', array[6]::smallint[],
    'Görselde bakım ve onarım alanında istihdam ifadesi vardır; ekran görüntüsünde pozisyonun devamı ve iletişim bilgisi görünmüyor. Harici kaynaklardan bulunan telefon PDF kaynağıymış gibi kaydedilmemiştir.',
    'researching'
  ),
  (
    'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)', null, null,
    array['Sekreter'],
    null, 'info@kti-koop.com',
    'güncel aday arayan firmalar.pdf', array[7]::smallint[],
    'Özgür Gazete paylaşımındaki ilan görselinde sekreter pozisyonu ve e-posta adresi yer alır.',
    'new'
  ),
  (
    'Münhal Kıbrıs', null, 'Lefkoşa – Dereboyu',
    array['Bayan Satış Danışmanı'],
    '0533 887 00 99', null,
    'güncel aday arayan firmalar.pdf', array[8]::smallint[],
    'Görselde Lefkoşa Dereboyu mağazasında tam zamanlı satış danışmanı arandığı ve Nebim programı ile tekstil/perakende deneyimi gibi nitelikler belirtildiği görülür. Bu kayıt işverenin adı değil, ilanı yayımlayan Münhal Kıbrıs kanalı olabilir; işveren eşleştirmesi ayrıca doğrulanmalıdır.',
    'researching'
  )
on conflict (
  lower(company_name),
  (coalesce(lower(branch_name), '')),
  (coalesce(lower(location), ''))
) do nothing;

commit;
