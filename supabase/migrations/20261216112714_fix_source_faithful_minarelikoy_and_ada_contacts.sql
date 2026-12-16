begin;

-- Correct the company identifier accidentally copied from the first Minarelikoy
-- job slug. The job slug and its history remain unchanged.
update public.companies
set name='Minareliköy Mutfak / Şarküteri İşvereni (unvan ilanda belirtilmemiş)',
    slug='minarelikoy-mutfak-sarkuteri-isvereni-unvan-belirtilmemis',
    profile_description='Minareliköy’de mutfak ve şarküteri personeli arayan, kaynak paylaşımlarında ticari unvanı açıklanmayan işveren.',
    categories=array['Gıda','Mutfak','Şarküteri']::text[],
    municipality='Lefkoşa',
    updated_at=pg_catalog.now()
where id='ac731356-cafe-47a7-b024-6f9a31656be2';

update public.jobs
set title='Yemek ve Meze Hazırlık Personeli – Minareliköy',
    summary='Minareliköy’de mutfakta yemek ve meze hazırlayabilecek deneyimli personel aranıyor.',
    description='Mutfakta çalışacak, yemek ve mezelerden anlayan, deneyimli, temiz ve tertipli bayan personel aranıyor. Yer: Minareliköy.',
    requirements='Yemek ve mezelerden anlamak; deneyimli, temiz ve tertipli olmak. Kaynak paylaşımında bayan aday tercihi belirtilmiştir.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Lefkoşa',
    moderation_note='Kaynak görselde işveren adı ve çalışma koşulları belirtilmemiştir. Telefon numarası görselde bozuk/eksik okunabildiği için aday iletişim alanına aktarılmadı. Bayan aday tercihi kaynakta yazmaktadır; yayın öncesi mevzuat uygunluğu değerlendirilmelidir.',
    updated_at=pg_catalog.now()
where id='d1cb65b7-4138-40ff-b9cd-aa871852f665';

-- Ada Dil's phone is explicitly identified on the poster as the channel
-- for CV submissions. It is not being inferred from a generic profile number.
update public.companies
set phone='0548 885 48 48',
    updated_at=pg_catalog.now()
where slug='ada-dil';

commit;
