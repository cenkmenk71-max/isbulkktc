-- İşBul KKTC: 2 yeni doğrulanmış KKTC işvereni ve 2 aktif platform ilanı.
-- İdempotent: `auth.users` + `public.companies` + `public.jobs` satırları
-- `ON CONFLICT (id) DO NOTHING` ile yeniden çalıştırıldığında tekrar müdahale etmez.
-- Tüm ilan metinleri ayrımcı/cinsiyet kısıtı içermiyor; yalnızca meslek ve
-- işletme tabanlı, yasal iş İlanı dilinde yazılmıştır.
begin;

-- İşBul platform operasyon kullanıcısı. `on_auth_user_created` tetikleyicisi
-- buna karşılık public.profiles satırını oluşturur (status = 'active').
-- created_by / reviewed_by dış anahtarları bu kimlik üzerinden bağlanır.
insert into auth.users (id, email, raw_user_meta_data)
values (
  '50000000-0000-5000-8000-000000000001',
  'platform-operasyon@isbulkktc.test',
  '{"display_name":"İşBul Platform Operasyonu"}'
)
on conflict (id) do nothing;

-- 2 doğrulanmış KKTC işvereni (verification_status = 'verified').
insert into public.companies (
  id, name, slug, verification_status, profile_description, categories,
  municipality, public_email, phone
)
values
  (
    '60000000-0000-6001-8000-000000000001',
    'Oral Companies',
    'oral-companies',
    'verified',
    'Lefkoşa merkezli yemek ve temizlik hizmetleri işletmesi; hijyen standartlarına uygun operasyonel ekip.',
    '{}'::text[],
    'Lefkoşa',
    null,
    '0533 842 55 00'
  ),
  (
    '60000000-0000-6001-8000-000000000002',
    'Nazif Misel Nail Studio',
    'nazif-misel-nail-studio',
    'verified',
    'Lefkoşa merkezli güzellik stüdyosu; kuaför, nakıl, kaş-bıyık şekillendirme ve kirpik uygulamaları.',
    '{}'::text[],
    'Lefkoşa',
    null,
    '0533 848 8584'
  )
on conflict (id) do nothing;

-- 2 aktif, doğrulanmış platform ilanı (status = 'published') ve
-- platform operasyonu personeli tarafından incelenmiş/yayınlanmış.
insert into public.jobs (
  id, company_id, created_by, title, slug, summary, description,
  job_type, workplace_mode, district, status, reviewed_by, reviewed_at,
  published_at, expires_at
)
values
  (
    '60000000-0000-6002-8000-000000000001',
    '60000000-0000-6001-8000-000000000001',
    '50000000-0000-5000-8000-000000000001',
    'Yemek ve Temizlik Personeli',
    'yemek-ve-temizlik-personeli-oral-companies',
    'Lefko’da yemek ve temizlik işlerinden anlayan, hijyen kurallarına özen gösteren deneyimli ekip arkadaşı aranıyor.',
    'Şirketimiz bünyesinde görevlendirilmek üzere yemek ve temizlik işlerinden anlayan, hijyen kurallarına özen gösteren deneyimli ekip arkadaşı istihdam edilecektir. WhatsApp CV Başvuru: 0533 842 55 00.',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    '50000000-0000-5000-8000-000000000001', now(), now(), now() + interval '90 days'
  ),
  (
    '60000000-0000-6002-8000-000000000002',
    '60000000-0000-6001-8000-000000000002',
    '50000000-0000-5000-8000-000000000001',
    'Güzellik Uzmanı ve Kuaför Ekip Arkadaşı',
    'guzellik-uzmani-ve-kuafor-nazif-misel-nail-studio',
    'Lefko’da yüzdelik çalışma modeliyle görev alacak, kaş ve bıyık şekillendirme, ipek kirpik uygulamalarında usta veya kalfa deneyimine sahip ekip arkadaşları aranmaktadır.',
    'Stüdyomuzda yüzdelik çalışma modeliyle görev alacak; ağda uygulamaları, kaş ve bıyık şekillendirme, ipek kirpik uygulamalarında usta veya kalfa deneyimine sahip, kuaför (saç uygulamaları) alanı için ustalık belgesi bulunan ekip arkadaşları aranmaktadır. İletişim ve Başvuru Tel: 0533 848 8584.',
    'full_time', 'on_site', 'Lefkoşa', 'published',
    '50000000-0000-5000-8000-000000000001', now(), now(), now() + interval '90 days'
  )
on conflict (id) do nothing;

commit;
