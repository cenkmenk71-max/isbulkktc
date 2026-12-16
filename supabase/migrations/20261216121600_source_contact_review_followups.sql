
begin;

update public.companies
set name = 'Suat Usta Şarküteri',
    phone = '0548 875 62 03',
    public_email = null,
    website = null,
    address = 'Şht. Mehmet Kemal Sokak, Küçük Kaymaklı, Lefkoşa, KKTC; ayrıca Erülkü Market arkası, Dağ Yolu, Garden Park No:1, Minareliköy, Lefkoşa, KKTC',
    municipality = 'Lefkoşa',
    profile_description = 'Suat Usta Şarküteri markası. Çevrimiçi işletme paylaşımlarında perakende Macro Kaymaklı şubesi ve Erülkü Market arkası, Dağ Yolu, Garden Park No:1, Minareliköy noktasında toptan/perakende satış bilgisi yer alıyor. Gönyeli işe alım ilanının gerçek çalışma şubesi işveren tarafından doğrulanmalıdır.',
    updated_at = pg_catalog.now()
where slug = 'gonyeli-sarkuteri-isvereni-teyit-gerekli';

-- The poster uses only a "No:" label, not a CV/WhatsApp/application direction.
-- Keep it off the public application-contact section until the employer confirms.
update public.jobs
set application_contact_name = null,
    application_contact_phone = null,
    application_contact_email = null,
    application_url = null,
    application_instructions = null,
    moderation_note = left(
      coalesce(moderation_note, '') ||
      ' İşveren adı, ilan numarasının Suat Usta Şarküteri işletme hattı ile birebir eşleşmesi nedeniyle bu marka ile ilişkilendirilmiştir. İş ilanı çalışma yeri Gönyeli der; çevrimiçi işletme paylaşımında Kaymaklı ve Minareliköy noktaları yer alır. Fiilî şube/çalışma adresi işverenden teyit edilmeli. Poster numarası yalnızca "No" etiketi taşıdığı için aday başvuru telefonu olarak yayımlanmaz.',
      1000
    ),
    updated_at = pg_catalog.now()
where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit';

-- These were internal review notes rather than candidate-facing application instructions.
update public.jobs
set application_instructions = null,
    updated_at = pg_catalog.now()
where slug = 'isletme-yoneticisi-dortyol';

-- Keep the stale-post warning in the admin moderation note, not in the candidate contact card.
update public.jobs
set application_instructions = 'Detaylı CV’nizi infomida@midagida.com adresine gönderin veya WhatsApp üzerinden 0548 829 71 74 numarasından iletişime geçin.',
    moderation_note = left(
      coalesce(moderation_note, '') ||
      ' Kaynak ilan tarihi 26 Ekim 2026; pozisyonun hâlen açık olup olmadığı yayımdan önce işverenle teyit edilmelidir.',
      1000
    ),
    updated_at = pg_catalog.now()
where slug = 'grafik-tasarim-uzmani-mida-gida';

commit;
