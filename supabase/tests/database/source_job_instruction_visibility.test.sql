begin;

select plan(11);

select ok(
  exists (select 1 from public.jobs where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit'),
  'the Gönyeli listing exists before checking its application content'
);
select is(
  (select application_instructions from public.jobs where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit'),
  null::text,
  'an unverified poster number is not shown as candidate application instructions'
);
select ok(
  (select moderation_note like '%No%etiketiyle%' from public.jobs where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit'),
  'the unverified source detail remains in the admin moderation note'
);

select ok(
  exists (select 1 from public.jobs where slug = 'isletme-yoneticisi-dortyol'),
  'the Dörtyol listing exists before checking its application content'
);
select is(
  (select application_instructions from public.jobs where slug = 'isletme-yoneticisi-dortyol'),
  null::text,
  'internal employer-identity review text is not shown as candidate instructions'
);
select ok(
  (select moderation_note like '%ticari unvanı%' from public.jobs where slug = 'isletme-yoneticisi-dortyol'),
  'the employer identity follow-up remains available to administrators'
);

select ok(
  exists (select 1 from public.jobs where slug = 'grafik-tasarim-uzmani-mida-gida'),
  'the Mida listing exists before checking its application content'
);
select is(
  (select application_instructions from public.jobs where slug = 'grafik-tasarim-uzmani-mida-gida'),
  'Detaylı CV’nizi infomida@midagida.com adresine gönderin veya WhatsApp üzerinden 0548 829 71 74 numarasından iletişime geçin.',
  'the Mida listing has clear candidate-facing application instructions'
);
select is(
  (select application_contact_email from public.jobs where slug = 'grafik-tasarim-uzmani-mida-gida'),
  'infomida@midagida.com',
  'the verified recruitment e-mail remains unchanged'
);
select is(
  (select application_contact_phone from public.jobs where slug = 'grafik-tasarim-uzmani-mida-gida'),
  '0548 829 71 74',
  'the source WhatsApp contact remains unchanged'
);
select ok(
  (select moderation_note like '%26 Ekim 2026%' from public.jobs where slug = 'grafik-tasarim-uzmani-mida-gida'),
  'the old-post verification warning is retained for admin moderation, not shown as application instructions'
);

select * from finish();
rollback;
