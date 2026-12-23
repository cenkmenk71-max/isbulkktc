begin;

-- Keep internal source-verification notes out of the candidate-facing
-- application_instructions field. Only update the exact values observed in
-- Production, and keep the original context in the admin-only moderation_note.
-- The contact fields for the Mida listing are required to match the verified
-- values before its candidate instruction is refreshed.

update public.jobs
set moderation_note = left(
      concat_ws(
        E'\n',
        nullif(pg_catalog.btrim(moderation_note), ''),
        'Kaynak paylaşımında numara yalnızca “No” etiketiyle yer aldığı için başvuru hattı olarak doğrulanmamıştır. İşveren tüzel unvanı doğrulanmalıdır.'
      ),
      1000
    ),
    application_instructions = null,
    updated_at = pg_catalog.now()
where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit'
  and application_instructions =
    'Kaynak paylaşımında yalnızca “No” etiketiyle bir numara yer aldığından bunun başvuru hattı olduğu doğrulanmamış; adaylara gösterilmez.'
  and application_contact_name is null
  and application_contact_phone is null
  and application_contact_email is null
  and application_url is null;

update public.jobs
set moderation_note = left(
      concat_ws(
        E'\n',
        nullif(pg_catalog.btrim(moderation_note), ''),
        'Kaynak paylaşımında işverenin ticari unvanı ve görev ayrıntıları net değildir. Başvuru hattı, numaranın başka bir işletmenin KKTC şube numarasıyla eşleşmesi nedeniyle adaylara gösterilmemelidir. İşveren unvanı ve başvuru alıcısı doğrulanmalıdır.'
      ),
      1000
    ),
    application_instructions = null,
    updated_at = pg_catalog.now()
where slug = 'isletme-yoneticisi-dortyol'
  and application_instructions =
    'İlan paylaşımı Dörtyol konumunu belirtir; işverenin resmî unvanı ve başvuru hattı, numaranın başka bir işletmenin KKTC şube numarasıyla eşleşmesi nedeniyle doğrulama beklemektedir.'
  and application_contact_name is null
  and application_contact_phone is null
  and application_contact_email is null
  and application_url is null;

update public.jobs
set application_instructions =
      'Detaylı CV’nizi infomida@midagida.com adresine gönderin veya WhatsApp üzerinden 0548 829 71 74 numarasından iletişime geçin.',
    moderation_note = left(
      concat_ws(
        E'\n',
        nullif(pg_catalog.btrim(moderation_note), ''),
        'Kaynak ilan tarihi 26 Ekim 2026’dır. Pozisyonun hâlen açık olduğu işverenden teyit edilmeden ilan onaylanmamalıdır. Kaynak afişte e-posta ve WhatsApp başvuru kanalları belirtilmiştir.'
      ),
      1000
    ),
    updated_at = pg_catalog.now()
where slug = 'grafik-tasarim-uzmani-mida-gida'
  and application_instructions =
    'Kaynak ilanda adaylardan detaylı CV’nin infomida@midagida.com adresine gönderilmesi veya afişteki WhatsApp numarasından başvuru yapılması istenmiştir. İlan tarihi eski olduğundan pozisyonun güncelliği işveren tarafından teyit edilmelidir.'
  and application_contact_email = 'infomida@midagida.com'
  and application_contact_phone = '0548 829 71 74';

commit;
