begin;

create table if not exists public.employer_prospects (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (char_length(source_key) between 3 and 80),
  employer_name text check (employer_name is null or char_length(employer_name) between 2 and 160),
  publisher_name text not null check (char_length(publisher_name) between 2 and 160),
  role_titles text[] not null default '{}',
  location text,
  source_contact_phone text check (source_contact_phone is null or char_length(source_contact_phone) between 4 and 40),
  source_contact_email text check (source_contact_email is null or char_length(source_contact_email) between 3 and 254),
  source_pages smallint[] not null default '{}',
  source_excerpt text not null default '',
  source_reference text not null default 'güncel aday arayan firmalar.pdf',
  status text not null default 'new'
    check (status in ('new', 'researching', 'contacted', 'verified', 'converted', 'closed')),
  internal_note text check (internal_note is null or char_length(internal_note) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists employer_prospects_status_created_idx
  on public.employer_prospects(status, created_at desc);
create index if not exists employer_prospects_employer_name_idx
  on public.employer_prospects(lower(employer_name))
  where employer_name is not null;
create index if not exists employer_prospects_reviewed_by_idx
  on public.employer_prospects(reviewed_by);

alter table public.employer_prospects enable row level security;
revoke all on table public.employer_prospects from public, anon, authenticated;
grant select, insert, update, delete on table public.employer_prospects to service_role;

create or replace function public.admin_list_employer_prospects()
returns table (
  id uuid,
  source_key text,
  employer_name text,
  publisher_name text,
  role_titles text[],
  location text,
  source_contact_phone text,
  source_contact_email text,
  source_pages smallint[],
  source_excerpt text,
  source_reference text,
  status text,
  internal_note text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
stable
as $$
begin
  if (select auth.uid()) is null
     or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
     or not public.has_platform_role('platform_admin')
     or not exists (
       select 1 from public.profiles p
       where p.id = (select auth.uid()) and p.status = 'active'
     ) then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  return query
  select p.id, p.source_key, p.employer_name, p.publisher_name, p.role_titles,
         p.location, p.source_contact_phone, p.source_contact_email, p.source_pages,
         p.source_excerpt, p.source_reference, p.status, p.internal_note,
         p.created_at, p.updated_at
  from public.employer_prospects p
  order by
    case p.status
      when 'new' then 0
      when 'researching' then 1
      when 'contacted' then 2
      when 'verified' then 3
      when 'converted' then 4
      else 5
    end,
    p.created_at desc;
end;
$$;

create or replace function public.admin_update_employer_prospect(
  _prospect_id uuid,
  _status text,
  _internal_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_previous_status text;
begin
  if v_actor is null
     or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
     or not public.has_platform_role('platform_admin')
     or not exists (
       select 1 from public.profiles p
       where p.id = v_actor and p.status = 'active'
     ) then
    raise exception 'An active MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if _status is null
     or _status not in ('new', 'researching', 'contacted', 'verified', 'converted', 'closed')
     or char_length(coalesce(_internal_note, '')) > 2000 then
    raise exception 'The prospect status or note is invalid.'
      using errcode = '22023';
  end if;

  select status into v_previous_status
  from public.employer_prospects
  where id = _prospect_id
  for update;

  if not found then
    raise exception 'The employer prospect was not found.' using errcode = 'P0002';
  end if;

  update public.employer_prospects
  set status = _status,
      internal_note = nullif(pg_catalog.btrim(coalesce(_internal_note, '')), ''),
      reviewed_by = v_actor,
      reviewed_at = now(),
      updated_at = now()
  where id = _prospect_id;

  insert into public.audit_logs(actor_id, action, resource_type, resource_id, metadata_redacted)
  values (
    v_actor,
    'employer_prospect.status_changed',
    'employer_prospect',
    _prospect_id,
    pg_catalog.jsonb_build_object('previous_status', v_previous_status, 'new_status', _status)
  );
end;
$$;

revoke all on function public.admin_list_employer_prospects() from public, anon, authenticated;
revoke all on function public.admin_update_employer_prospect(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_employer_prospects() to authenticated;
grant execute on function public.admin_update_employer_prospect(uuid, text, text) to authenticated;

insert into public.employer_prospects
  (source_key, employer_name, publisher_name, role_titles, location, source_contact_phone,
   source_contact_email, source_pages, source_excerpt)
values
  ('narin-eatery-lefkosa', 'Narin Eatery', 'İŞ - İŞÇİ ARIYORUM - KKTC',
   array['Kasiyer / Ön Satış Sorumlusu'], 'Lefkoşa', '0548 895 30 33', null,
   array[1,2,9]::smallint[],
   'PDF sayfa 1-2 aynı görselin tekrarıdır; sayfa 9 aynı işverenin ikinci paylaşımıdır. Sayfa 1: asgari ücret + yasal haklar, günde 1 öğün, kurumsal/düzenli ortam, eğitim/gelişim; lojman ve ulaşım desteği yoktur. Ekip çalışması vurgulanır.'),
  ('luna-chicken-komi', 'Luna Chicken', 'hatay iskenderun.iş ilanları',
   array['Komi'], null, '0555 027 31 31', null,
   array[3]::smallint[], 'PDF sayfa 3: Komi personeli aranıyor.'),
  ('mado-lefkosa-dereboyu', 'MADO', 'KKTC İŞ ve ELEMAN ARANIYOR',
   array['Paket servis elemanı'], 'Lefkoşa - Dereboyu', null, null,
   array[4]::smallint[], 'PDF sayfa 4: Motor ehliyeti olan; esnek çalışma saatlerine uygun aday aranıyor. KKTC vatandaşı olmak avantaj sağlayacaktır. PDF iletişim numarası göstermiyor.'),
  ('pidecy-girne', 'PideCY', 'İŞ - İŞÇİ ARIYORUM - KKTC',
   array['Paketçi','Temizlik Personeli','Kebap Ustası','Fırıncı'], 'Girne - Öğretmenevi yakını, Milli Arşiv karşısı',
   '+90 548 877 4141', null, array[5]::smallint[],
   'PDF sayfa 5: Deneyimli veya öğrenmeye istekli; sorumluluk sahibi, ekip çalışmasına uyumlu ve yoğun tempoya ayak uydurabilecek adaylar aranıyor.'),
  ('taskin-homes-maintenance', 'Taşkın Homes', 'Taşkın Homes',
   array['Konut tipi yapıların bakım ve onarımı'], null, null, null,
   array[6]::smallint[], 'PDF sayfa 6: Münhal paylaşımı. Açıklamanın devamı ekran görüntüsünde kesildiği için pozisyon ayrıntıları ve iletişim bilgisi eklenmedi.'),
  ('kti-koop-secretary', 'Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP)', 'Özgür Gazete',
   array['Sekreter'], null, null, 'info@kti-koop.com',
   array[7]::smallint[], 'PDF sayfa 7: Güncel CV ile info@kti-koop.com adresine başvuru. Son başvuru: 22 Aralık 2026, saat 17:00.'),
  ('munhal-kibris-clothing-retail-confidential', null, 'Münhal Kıbrıs',
   array['Satış Danışmanı'], 'Lefkoşa - Dereboyu',
   '0533 887 00 99', null, array[8]::smallint[],
   'PDF sayfa 8: İşverenin adı paylaşılmayan bayan giyim mağazası. Tam zamanlı, deneyimli satış danışmanı; Nebim bilgisi, tekstil/benzer sektörde en az 2 yıl deneyim, güçlü iletişim ve ana dili Türkçe şartları. Güncel CV WhatsApp üzerinden isteniyor. Münhal Kıbrıs ilan yayıncısıdır; işveren olarak kaydedilmemiştir.')
on conflict (source_key) do update set
  employer_name = excluded.employer_name,
  publisher_name = excluded.publisher_name,
  role_titles = excluded.role_titles,
  location = excluded.location,
  source_contact_phone = excluded.source_contact_phone,
  source_contact_email = excluded.source_contact_email,
  source_pages = excluded.source_pages,
  source_excerpt = excluded.source_excerpt,
  updated_at = now();

commit;
