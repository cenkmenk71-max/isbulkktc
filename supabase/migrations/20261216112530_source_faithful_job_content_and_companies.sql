begin;

select pg_advisory_xact_lock(hashtext('isbulkktc:source-faithful-job-content:2026-12-16'));

-- Correct public company data without changing verification status or memberships.
with source_company_data(
 slug,name,website,phone,public_email,address,municipality,profile_description,verified_logo_url,categories
) as (values
(
 'kacar-motors-cyp',
 'Kaçar Motors Cyp',
 null,
 '0542 857 77 98',
 null,
 '3. Cadde, Organize Sanayi Bölgesi, Gazimağusa, Tuzla, KKTC',
 'Mağusa',
 'Kaçar Motors Cyp; Gazimağusa Büyük Sanayi bölgesinde otomotiv alanında faaliyet gösteren işletme. İşveren adı ve iletişim bilgisi kaynak münhal ilanıyla eşleştirilmiştir.',
 '/logos/kacar-motors.svg',
 array['Otomotiv']::text[]
),
(
 'agrimar-supermarket',
 'AgriMar Süpermarket',
 'https://www.agritechtradingltd.com/',
 '0546 998 90 09',
 'ibrahim@agritechtradingltd.com',
 'Dila Dükkanları No:1, Güzelyurt–Kalkanlı Caddesi, Güzelyurt, KKTC',
 'Güzelyurt',
 'AgriMar Süpermarket, Agritech Trading Ltd. ile ilişkili perakende/süpermarket markasıdır. Kaynak personel ilanı Güzelyurt–Kalkanlı yolu üzerindeki şubeyi belirtmektedir.',
 '/logos/agrimar-supermarket.svg',
 array['Perakende','Süpermarket']::text[]
),
(
 'mida-gida-ltd',
 'Mida Gıda Ltd.',
 'https://midagida.com/',
 '+90 548 888 64 32',
 'infomida@midagida.com',
 'Haspolat 9002 Sokak No:2, Haspolat, Lefkoşa, KKTC',
 'Lefkoşa',
 'Mida Gıda Ltd., Lefkoşa merkezli ithalat ve dağıtım şirketidir.',
 '/logos/mida-gida.svg',
 array['Gıda','İthalat','Dağıtım']::text[]
),
(
 'akfinans-bank-ltd',
 'Akfinans Bank Ltd.',
 'https://www.akfinansbank.com.tr/',
 '0 (392) 228 70 20',
 'info@akfinansbank.com',
 '130–132 Girne Caddesi, Lefkoşa, KKTC',
 'Lefkoşa',
 'Akfinans Bank Ltd.; Lefkoşa ve Girne şubeleri bulunan bankacılık kuruluşu.',
 'https://www.akfinansbank.com.tr/img/logo-dark.png',
 array['Bankacılık','Finans']::text[]
),
(
 'viral-hair-club',
 'Viral Hair Club',
 null,
 '0542 875 07 89',
 null,
 null,
 'Girne',
 'Viral Hair Club; Girne Merkez’de kuaför ekibi için personel aradığını belirten iş ilanındaki işletme markası.',
 '/logos/viral-hair-club.svg',
 array['Kuaför','Kişisel Bakım']::text[]
),
(
 'girne-isletmesi-yonetici-asistani-unvan-teyidi',
 'Taşkın Construction (Taşkın Homes)',
 'https://www.taskinhomes.com/',
 '+90 533 885 65 45',
 'sales@taskinconstruction.com',
 'Ecevit Caddesi, Ata Tower, Kat 7, Daire 720, Hirondel Çemberi, Girne, KKTC',
 'Girne',
 'Taşkın Construction; Taşkın Homes markasıyla Girne’de gayrimenkul ve inşaat projeleri geliştiren şirket.',
 'https://www.taskinhomes.com/images/logo.png',
 array['İnşaat','Gayrimenkul']::text[]
),
(
 'alasia-ozok-group-isveren-tuzel-kisilik-teyidi',
 'Özok Group',
 'https://www.ozokgroup.com/',
 '+90 392 444 90 09',
 null,
 'Mağusa Anayolu Üzeri, Haspolat Kavşağı, Özok Hyundai Plaza, Lefkoşa, KKTC',
 'Lefkoşa',
 'Özok Group, KKTC''de mobilya, otomotiv, inşaat, yurt işletmeciliği, alışveriş merkezi ve başka alanlarda faaliyet gösteren şirketler topluluğudur.',
 null,
 array['Şirketler Grubu']::text[]
),
(
 'burj-guzellik-merkezi',
 'Burj Güzellik Merkezi',
 null,
 '0533 856 92 02',
 null,
 null,
 'Girne',
 'Burj Güzellik Merkezi; kaynak iş ilanında Çatalköy, Girne konumuyla belirtilen güzellik işletmesi.',
 null,
 array['Güzellik','Kişisel Bakım']::text[]
),
(
 'dortyol-isletmesi-unvan-teyidi-gerekli',
 'Dörtyol İşletmesi (işletme adı ilanda belirtilmemiş)',
 null,
 '0548 864 48 68',
 null,
 null,
 'Mağusa',
 'Gazimağusa Dörtyol''da işletme yöneticisi arayan, kaynak ilanda ticari unvanı belirtilmeyen işveren.',
 null,
 array[]::text[]
),
(
 'ercan-havalimani-kafe-restoran-isvereni-unvan-teyidi',
 'Ercan Havalimanı Kafe-Restoranı (işletme adı ilanda belirtilmemiş)',
 null,
 '0533 857 58 58',
 null,
 null,
 'Lefkoşa',
 'Ercan Havalimanı''nda bulunan kafe-restoran için barista ve aşçı arayan işveren. MÜNHAL Kıbrıs ilanı yayımlayan kanaldır; işletmenin ticari unvanı afişte yer almamaktadır.',
 null,
 array['Yiyecek ve İçecek']::text[]
),
(
 'girne-ozel-hane-isvereni-kimlik-teyidi',
 'Girne Özel Hane İşvereni',
 null,
 '0533 880 88 05',
 null,
 null,
 'Girne',
 'Girne''de yatılı ev yardımcısı ve çocuk bakımı personeli arayan özel hane işvereni. Kişisel kimlik ve özel adres bilgileri yayımlanmaz.',
 null,
 array[]::text[]
),
(
 'girne-sosyal-medya-isvereni-unvan-teyidi',
 'Girne Sosyal Medya İşvereni (işveren adı ilanda belirtilmemiş)',
 null,
 '+90 542 883 82 42',
 null,
 null,
 'Girne',
 'Girne Merkez''de ofiste çalışacak sosyal medya uzmanı arayan; kaynak paylaşımında ticari unvanı belirtilmeyen işveren.',
 null,
 array['Pazarlama','Dijital Medya']::text[]
),
(
 'lefkosa-aluminyum-isvereni-unvan-teyidi',
 'Lefkoşa Alüminyum İşvereni (işveren adı ilanda belirtilmemiş)',
 null,
 '0533 843 18 20',
 null,
 null,
 'Lefkoşa',
 'Lefkoşa''da alüminyum doğrama, imalat ve montaj ustası arayan; kaynak ilanda ticari unvanı belirtilmeyen işveren.',
 null,
 array['İmalat','Alüminyum']::text[]
),
(
 'lefkosa-kafeterya-isvereni-unvan-teyidi',
 'Lefkoşa Kafeteryası (işletme adı ilanda belirtilmemiş)',
 null,
 '0542 868 51 97',
 null,
 null,
 'Lefkoşa',
 'Lefkoşa''da haftada beş gün, günde altı saat aşçı çalıştıracak kafeterya. Kaynak ilanda işletmenin adı belirtilmemektedir.',
 null,
 array['Yiyecek ve İçecek']::text[]
),
(
 'minarelikoy-sarkuteri-isvereni-unvan-teyidi-gerekli',
 'Minareliköy Şarküteri İşvereni (işletme adı ilanda belirtilmemiş)',
 null,
 null,
 null,
 null,
 'Lefkoşa',
 'Minareliköy''de şarküteri/mutfak personeli arayan; kaynak paylaşımlarında ticari unvanı açıklanmayan işveren.',
 null,
 array['Gıda','Şarküteri']::text[]
)
)
update public.companies c
set name=s.name,
    website=s.website,
    phone=s.phone,
    public_email=s.public_email,
    address=s.address,
    municipality=s.municipality,
    profile_description=s.profile_description,
    verified_logo_url=s.verified_logo_url,
    categories=s.categories,
    updated_at=pg_catalog.now()
from source_company_data s
where c.slug=s.slug;

-- Rename the existing generic Girne employer to its verified company identity.
update public.companies
set name='Taşkın Construction (Taşkın Homes)',
    slug='taskin-construction',
    website='https://www.taskinhomes.com/',
    phone='+90 533 885 65 45',
    public_email='sales@taskinconstruction.com',
    address='Ecevit Caddesi, Ata Tower, Kat 7, Daire 720, Hirondel Çemberi, Girne, KKTC',
    municipality='Girne',
    profile_description='Taşkın Construction; Taşkın Homes markasıyla Girne’de gayrimenkul ve inşaat projeleri geliştiren şirket.',
    verified_logo_url='https://www.taskinhomes.com/images/logo.png',
    categories=array['İnşaat','Gayrimenkul']::text[],
    updated_at=pg_catalog.now()
where slug='girne-isletmesi-yonetici-asistani-unvan-teyidi';

update public.jobs
set title='İngilizce Öğretmeni – Yarı Zamanlı',
    summary='Ada Dil, yarı zamanlı İngilizce öğretmeni arıyor.',
    description='Ada Dil, yarı zamanlı İngilizce öğretmeni arıyor. Afişteki açık pozisyon: Part Time İngilizce Öğretmeni. Dersler online veya yüz yüze yürütülebilir.',
    requirements='İngilizce konuşma ve yazma becerisi çok iyi olan mezun veya üniversite öğrencisi bayan eğitimciler.',
    responsibilities='',
    job_type='part_time',
    workplace_mode='hybrid',
    district=null,
    moderation_note='Kaynak afiş aynı anda Part Time ve Full Time olmak üzere iki ayrı açık pozisyon listeliyor. Bu kayıt Part Time pozisyonudur. Başvuru afişteki 0548 885 48 48 numarasına CV gönderilerek yapılır.',
    updated_at=pg_catalog.now()
where id='09956e1f-f65c-420c-b593-5f408730ed3a';

update public.jobs
set title='Depo Personeli',
    summary='AgriMar Süpermarket depo personeli arıyor.',
    description='Büyüyen AgriMar ailesinde siz de yerinizi alın! Açık pozisyon: Depocu. AgriMar Süpermarket, tecrübeli ve kalifiye ekip arkadaşları arıyor.',
    requirements='Tecrübeli ve kalifiye ekip arkadaşı.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Güzelyurt',
    moderation_note='Kaynak afişte pozisyon adı Depocu olarak verilmiştir. Çalışma türü ve vardiya afişte belirtilmemiştir. Başvuru iletişimi afişte 0546 998 90 09 ve ibrahim@agritechtradingltd.com olarak gösterilmiştir.',
    updated_at=pg_catalog.now()
where id='eac9c823-6fca-4742-8fc4-065287c90bed';

update public.jobs
set title='Kasiyer',
    summary='AgriMar Süpermarket kasiyer arıyor.',
    description='Büyüyen AgriMar ailesinde siz de yerinizi alın! Açık pozisyon: Kasiyer. AgriMar Süpermarket, tecrübeli ve kalifiye ekip arkadaşları arıyor.',
    requirements='Tecrübeli ve kalifiye ekip arkadaşı.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Güzelyurt',
    moderation_note='Kaynak afişte pozisyon adı Kasiyer olarak verilmiştir. Çalışma türü ve vardiya afişte belirtilmemiştir. Başvuru iletişimi afişte 0546 998 90 09 ve ibrahim@agritechtradingltd.com olarak gösterilmiştir.',
    updated_at=pg_catalog.now()
where id='ecad72a2-6df7-4207-9fd4-82b58f9b103a';

update public.jobs
set title='Muhasebe Personeli',
    summary='AgriMar Süpermarket muhasebe personeli arıyor.',
    description='Büyüyen AgriMar ailesinde siz de yerinizi alın! Açık pozisyon: Muhasebe. AgriMar Süpermarket, tecrübeli ve kalifiye ekip arkadaşları arıyor.',
    requirements='Tecrübeli ve kalifiye ekip arkadaşı.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Güzelyurt',
    moderation_note='Kaynak afişte pozisyon adı Muhasebe olarak verilmiştir. Çalışma türü ve görev ayrıntıları afişte belirtilmemiştir. Başvuru iletişimi afişte 0546 998 90 09 ve ibrahim@agritechtradingltd.com olarak gösterilmiştir.',
    updated_at=pg_catalog.now()
where id='3848e8e9-67a8-4100-bf4b-47eecb0c2acd';

update public.jobs
set title='Raf Personeli',
    summary='AgriMar Süpermarket raf personeli arıyor.',
    description='Büyüyen AgriMar ailesinde siz de yerinizi alın! Açık pozisyon: Rafçı. AgriMar Süpermarket, tecrübeli ve kalifiye ekip arkadaşları arıyor.',
    requirements='Tecrübeli ve kalifiye ekip arkadaşı.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Güzelyurt',
    moderation_note='Kaynak afişte pozisyon adı Rafçı olarak verilmiştir. Çalışma türü ve vardiya afişte belirtilmemiştir. Başvuru iletişimi afişte 0546 998 90 09 ve ibrahim@agritechtradingltd.com olarak gösterilmiştir.',
    updated_at=pg_catalog.now()
where id='1f5c6f8b-8d6b-4e38-b414-22479fa6b225';

update public.jobs
set title='Banka Memuru – Girne',
    summary='Akfinans Bank, Girne şubesi için banka memuru arıyor.',
    description='Akfinans Bank kariyer ilanı: Girne’de banka memuru arıyoruz.',
    requirements='KKTC vatandaşı olmak; bankacılık ve finans, işletme, ekonomi, hukuk vb. bölümlerden mezun olmak. Tercihen bankacılık sektöründe tecrübeli olmak. İyi derecede İngilizce bilmek avantaj sayılacaktır. İletişim yönü güçlü ve ekip çalışmasına yatkın olmak.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Girne',
    moderation_note='Kaynak afişte Girne için Banka Memuru pozisyonu yer alır. Başvuru bağlantısı: https://www.akfinansbank.com.tr/basvuru-formu/ . Bankanın telefon ve e-posta bilgileri şirket profilindedir.',
    updated_at=pg_catalog.now()
where id='7b52f499-aef0-4260-9c5e-6b44a70ec9dd';

update public.jobs
set title='Şube Şefi / Banka Memuru – Lefkoşa',
    summary='Akfinans Bank, Lefkoşa şubesi için şube şefi veya banka memuru arıyor.',
    description='Akfinans Bank kariyer ilanı: Lefkoşa’da Şube Şefi / Memur arıyoruz.',
    requirements='KKTC vatandaşı olmak; bankacılık ve finans, işletme, ekonomi, hukuk vb. bölümlerden mezun olmak. Tercihen bankacılık sektöründe tecrübeli olmak. İyi derecede İngilizce bilmek avantaj sayılacaktır. İletişim yönü güçlü ve ekip çalışmasına yatkın olmak.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Lefkoşa',
    moderation_note='Kaynak afişte Lefkoşa için Şube Şefi / Memur pozisyonu yer alır. Başvuru bağlantısı: https://www.akfinansbank.com.tr/basvuru-formu/ . Bankanın telefon ve e-posta bilgileri şirket profilindedir.',
    updated_at=pg_catalog.now()
where id='a83274cd-01b0-4ec5-a5a1-9ff92a42c388';

update public.jobs
set title='Grafik Tasarımcı',
    summary='Özok Group, grup bünyesinde görevlendirilmek üzere grafik tasarımcı arıyor.',
    description='Grubumuz bünyesinde istihdam edilmek üzere Grafik Tasarımcı arıyoruz.',
    requirements='',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district=null,
    moderation_note='Kaynak afişte işveren olarak Özok Group’un grup bünyesinde istihdamı belirtilmiştir. Afişte görev yeri, çalışma modeli ve ayrıntılı nitelikler yer almaz. Başvuru bilgisi: 0548 851 01 11 ve www.ozokkariyer.com.',
    updated_at=pg_catalog.now()
where id='8ee66dd1-f123-4d81-886c-781d154b604b';

update public.jobs
set title='Manikür ve Pedikür Personeli',
    summary='Burj Güzellik Merkezi, Çatalköy’de manikür ve pedikür personeli arıyor.',
    description='BURJ GÜZELLİK MERKEZİ – PERSONEL ARANIYOR! Çatalköy / Girne. Çatalköy’de faaliyet gösteren Burj Güzellik Merkezi bünyesinde çalışmak üzere, manikür ve pedikür alanında deneyimli, işini titizlikle yapan, güler yüzlü ve profesyonel ekip arkadaşları arıyoruz.',
    requirements='Manikür ve pedikür alanında deneyimli; işini titizlikle yapan; güler yüzlü ve profesyonel.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Girne',
    moderation_note='Kaynak ilanda çalışma türü ve çalışma modeli belirtilmemiştir. Başvuru için WhatsApp numarası 0533 856 92 02 olarak açıkça verilmiştir.',
    updated_at=pg_catalog.now()
where id='589524f6-69ac-4330-990d-7de8bdf071d9';

update public.jobs
set title='İşletme Yöneticisi',
    summary='Gazimağusa Dörtyol''daki işyeri için yönetici aranıyor.',
    description='İşyerimizin yöneticisini arıyoruz. Bay veya bayan. Detaylar WhatsApp''tan görüşülecek. Yer: Gazimağusa, Dörtyol.',
    requirements='Bay veya bayan adaylar.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Mağusa',
    moderation_note='Kaynak paylaşımında işverenin ticari unvanı ve görev ayrıntıları yer almıyor. WhatsApp iletişim numarası 0548 864 48 68 olarak verilmiştir.',
    updated_at=pg_catalog.now()
where id='4de26ec7-1da1-42cc-82f3-ba5e9b897f13';

update public.jobs
set title='Aşçı – Ercan Havalimanı Kafe-Restoranı',
    summary='Ercan Havalimanı''ndaki kafe-restoran için aşçı aranıyor.',
    description='Ercan Havalimanı’nda bulunan kafe-restoranımızda görevlendirilmek üzere AŞÇI arayışımız bulunmaktadır. (TC veya KKTC vatandaşı).',
    requirements='TC veya KKTC vatandaşı olmak. Mutfak tecrübesine sahip olmak. Güler yüzlü ve takım çalışmasına yatkın olmak.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district=null,
    moderation_note='İlan MÜNHAL Kıbrıs tarafından yayımlanmıştır; MÜNHAL işveren değildir. İşverenin ticari unvanı afişte açıklanmamıştır. Çalışma yeri Ercan Havalimanı’dır. Başvuru yalnızca WhatsApp üzerinden fotoğraflı CV gönderilerek kabul edilir: 0533 857 58 58.',
    updated_at=pg_catalog.now()
where id='2862138e-1c06-463c-b208-23ae5cd5b4e1';

update public.jobs
set title='Barista – Ercan Havalimanı Kafe-Restoranı',
    summary='Ercan Havalimanı''ndaki kafe-restoran için barista aranıyor.',
    description='Ercan Havalimanı’nda bulunan kafe-restoranımızda görevlendirilmek üzere BARİSTA arayışımız bulunmaktadır. (TC veya KKTC vatandaşı).',
    requirements='TC veya KKTC vatandaşı olmak. Bar deneyimi olan; güler yüzlü ve takım çalışmasına yatkın olmak.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district=null,
    moderation_note='İlan MÜNHAL Kıbrıs tarafından yayımlanmıştır; MÜNHAL işveren değildir. İşverenin ticari unvanı afişte açıklanmamıştır. Çalışma yeri Ercan Havalimanı’dır. Başvuru yalnızca WhatsApp üzerinden fotoğraflı CV gönderilerek kabul edilir: 0533 857 58 58.',
    updated_at=pg_catalog.now()
where id='6f04fe1f-be19-408d-9e51-86b67a7245f6';

update public.jobs
set title='Yönetici Asistanı',
    summary='Taşkın Construction, Girne''deki şirketi bünyesinde yönetici asistanı istihdam edecek.',
    description='Şirketimiz bünyesinde görevlendirilmek üzere “YÖNETİCİ ASİSTANI” istihdam edilecektir.',
    requirements='',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Girne',
    moderation_note='Kaynak münhal paylaşımı Taşkın Homes hesabından yayımlanmıştır. Şirketin resmî ticari web sitesi ve Girne merkez adresi şirket profilinde doğrulanmıştır. İlan yalnızca Yönetici Asistanı pozisyonunu ve Girne irtibat hattını belirtmektedir.',
    updated_at=pg_catalog.now()
where id='04594776-a157-4dac-a04c-f60ccf3e04f3';

update public.jobs
set title='Rusça Bilen Yatılı Ev Yardımcısı ve Çocuk Bakım Personeli',
    summary='Girne''de Rusça bilen, ev işleri ve çocuklarla ilgilenebilen yatılı personel aranıyor.',
    description='Ada içi Rusçası olan, ev işinde deneyimli, temizlik ve ütü yapabilen, çocuklarla anlaşabilen ve çocuklarla oyunlar kurabilen yatılı bayan personel aranıyor. Yer: Girne.',
    requirements='Rusça bilgisi; ev işleri, temizlik ve ütü deneyimi; çocuklarla iyi iletişim kurabilmek ve çocuklarla oyun kurabilmek.',
    responsibilities='Ev işleri, temizlik, ütü ve çocuklarla ilgilenme.',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Girne',
    moderation_note='Kaynak paylaşımı özel hane tarafından yapılmıştır; işverenin kişisel kimliği ve açık adresi yayımlanmamıştır. Başvuru WhatsApp numarası 0533 880 88 05 olarak açıkça verilmiştir. Yatılı çalışmanın koşulları ve görev kapsamı yayın öncesi işverenle netleştirilmelidir.',
    updated_at=pg_catalog.now()
where id='9f262d54-f694-4144-bed9-21928a8cb0af';

update public.jobs
set title='Sosyal Medya Uzmanı',
    summary='Girne Merkez''de ofiste çalışacak sosyal medya uzmanı aranıyor.',
    description='Girne Merkez’de ofiste çalışacak Sosyal Medya Uzmanı aranmaktadır. Bayan çalışma arkadaşı aranmaktadır.',
    requirements='Sosyal medya uzmanlığı. Kaynak paylaşımında bayan çalışma arkadaşı tercihi belirtilmiştir.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Girne',
    moderation_note='Kaynak paylaşımında işverenin unvanı belirtilmemiştir. Kadın aday tercihi kaynak metinde yer alır; yayın onayında istihdam mevzuatı bakımından değerlendirilmelidir. CV başvurusu WhatsApp üzerinden 0542 883 82 42 numarasına yapılır.',
    updated_at=pg_catalog.now()
where id='54c3ad65-201b-4054-b30e-75ce850cfa1a';

update public.jobs
set title='Şarküteri Personeli',
    summary='Lefkoşa-Gönyeli''de tecrübeli şarküteri personeli aranıyor.',
    description='Lefkoşa-Gönyeli’de tecrübeli bayan şarküteri personeli aranıyor.',
    requirements='Şarküteri alanında deneyim.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Lefkoşa',
    moderation_note='Kaynak paylaşımında telefon numarası “No:” ibaresinden sonra geçmekle birlikte başvuru hattı olarak açıkça tanımlanmamıştır; çalışan/şirket içi hat ihtimali nedeniyle aday iletişim alanına aktarılmadı. İşverenin ticari unvanı belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='a7f795e7-982f-4e2e-83ee-c97b79f7f44a';

update public.jobs
set title='Çay ve Kahve Servis Personeli',
    summary='İnşaat şirketi bünyesinde ikram ve mutfak düzeninden sorumlu çay-kahve servis personeli aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Çay & Kahve Servis Personeli: İkram ve mutfak düzeninden sorumlu olacak. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Kaynak ilanda kadın aday tercihi belirtilmiştir.',
    responsibilities='İkram ve mutfak düzeninden sorumlu olmak.',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Kadın aday tercihi kaynakta açıkça yazmaktadır; istihdam mevzuatı bakımından onay öncesi değerlendirilmelidir. Aylık 86.000 TL + prim + ikramiye bilgisi kaynaktan alınmıştır; brüt/net ayrımı belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='7409bc29-0cf0-4632-9bf9-69678dc8cefe';

update public.jobs
set title='Çocuk Bakıcısı',
    summary='İnşaat şirketinin özel yaşam alanları bünyesinde çocuk bakıcısı aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Çocuk Bakıcısı: Çocuk bakımında deneyimli ve düzenli çalışabilecek. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Çocuk bakımında deneyimli ve düzenli çalışabilecek. Kaynak ilanda kadın aday tercihi belirtilmiştir.',
    responsibilities='Çocuk bakımı.',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Kadın aday tercihi kaynakta açıkça yazmaktadır; istihdam mevzuatı bakımından onay öncesi değerlendirilmelidir. Çalışma alanı özel yaşam alanlarıdır; çocukların yaşları ve bakım kapsamı kaynakta belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='53160351-7a83-4958-8dd6-719f0dbf82a7';

update public.jobs
set title='Ehliyetli Sürücü',
    summary='İnşaat şirketi bünyesinde görevlerde araç kullanabilecek ehliyetli sürücü aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Ehliyetli Sürücü (Kadın / Erkek): Aktif olarak araç kullanan ve görevlerde araç kullanabilecek. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Ehliyetli olmak ve aktif olarak araç kullanabilmek.',
    responsibilities='Şirket görevlerinde araç kullanmak.',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Ehliyet sınıfı kaynakta belirtilmemiştir. Aylık ücretin brüt/net niteliği açıklanmamıştır.',
    updated_at=pg_catalog.now()
where id='952abf92-9edf-4e1d-8e7a-225f2cb0ebfe';

update public.jobs
set title='Güvenlik Görevlisi',
    summary='İnşaat şirketi bünyesinde güvenlik düzenini sağlayacak görevli aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Güvenlik Görevlisi (Kadın / Erkek): Güvenlik düzenini sağlayacak. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Kaynak ilanda kadın veya erkek adaylar için başvuru kabul edildiği belirtilmiştir.',
    responsibilities='Güvenlik düzenini sağlamak.',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Güvenlik için gereken belge/lisans ve vardiya kaynağında açıklanmamıştır. Aylık ücretin brüt/net niteliği belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='51ba27ea-fabc-466d-84f6-f88c47120554';

update public.jobs
set title='Sekreter',
    summary='Büyüyen inşaat şirketi bünyesinde sekreter aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Sekreter (Kadın): Kendini sürekli geliştiren, iletişim becerisi güçlü, büyüyen şirket yapısına uyum sağlayabilecek. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Kendini sürekli geliştiren, iletişim becerisi güçlü ve büyüyen şirket yapısına uyum sağlayabilecek. Kaynak ilanda kadın aday tercihi belirtilmiştir.',
    responsibilities='',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Kadın aday tercihi kaynakta açıkça yazmaktadır; istihdam mevzuatı bakımından onay öncesi değerlendirilmelidir. Aylık ücretin brüt/net niteliği belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='62fab342-97ab-484e-949d-67669b60c37d';

update public.jobs
set title='Temizlik Görevlisi',
    summary='İnşaat şirketinin ofisi ve villalarının temizliğinden sorumlu görevli aranıyor.',
    description='Köklü ve büyüyen inşaat şirketimiz, yurt içi ve yurt dışında büyük ölçekli projeleri ve özel yaşam alanları bünyesinde sürekli ve tam zamanlı çalışabilecek ekip arkadaşları arıyor. Temizlik Görevlisi (Kadın): Şirket ofisi ve villa temizliğinden sorumlu olacak. Aylık ücret: 86.000 TL + prim + ikramiye.',
    requirements='Kaynak ilanda kadın aday tercihi belirtilmiştir.',
    responsibilities='Şirket ofisi ve villa temizliğinden sorumlu olmak.',
    job_type='full_time',
    workplace_mode='on_site',
    district=null,
    moderation_note='Kaynak paylaşımında şirketin ticari unvanı, işyeri adresi ve başvuru telefonu yer almamaktadır. Kadın aday tercihi kaynakta açıkça yazmaktadır; istihdam mevzuatı bakımından onay öncesi değerlendirilmelidir. Aylık ücretin brüt/net niteliği belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='d02e983e-6cbc-4d12-befc-65274b802b83';

update public.jobs
set title='Bayan Personel – Ön Muhasebe ve Pazarlama',
    summary='Kaçar Motors, ön muhasebe ve pazarlama alanlarında çalışabilecek personel arıyor.',
    description='MÜNHAL – BAYAN PERSONEL ARANIYOR. Kaçar Motors bünyesinde görevlendirilmek üzere; ön muhasebe ve pazarlama alanlarında çalışabilecek, güler yüzlü, iletişim becerileri güçlü, sorumluluk sahibi bayan çalışma arkadaşı arıyoruz. İş adresi: Mağusa Büyük Sanayi, Gazimağusa.',
    requirements='Ön muhasebe ve pazarlama alanlarında çalışabilecek; güler yüzlü, iletişim becerileri güçlü ve sorumluluk sahibi olmak. Kaynak ilanda bayan çalışma arkadaşı tercihi belirtilmiştir.',
    responsibilities='Ön muhasebe ve pazarlama alanlarında çalışmak.',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Mağusa',
    moderation_note='Bu ilan, kaynak görseldeki tek birleşik Kaçar Motors münhalidir. Ön Muhasebe ve Pazarlama ayrı ilanlar değildir. Adayların belirtilen 0542 857 77 98 numarasından Kaçar Motors ile iletişime geçmeleri istenir. Kadın aday tercihi kaynakta açıkça yazmaktadır; istihdam mevzuatı bakımından onay öncesi değerlendirilmelidir.',
    updated_at=pg_catalog.now()
where id='115d74f8-7c86-4ec2-a014-ac490766df08';

update public.jobs
set title='Mükerrer kayıt – Kaçar Motors birleşik ilanı',
    summary='Yayınlanacak bağımsız bir pozisyon değildir; ön muhasebe ve pazarlama tek kaynak ilanında birlikte geçer.',
    description='Bu kayıt, Kaçar Motors''un kaynak görselindeki aynı birleşik münhalin eski ayrı Pazarlama Personeli kaydıdır. Adaylara gösterilecek bağımsız bir ilan değildir. Asıl içerik “Bayan Personel – Ön Muhasebe ve Pazarlama” kaydında birleştirilmiştir.',
    requirements='',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district='Mağusa',
    moderation_note='MÜKERRER KAYIT. Kaynak afişte Ön Muhasebe ve Pazarlama tek personel ilanında yer alır. Bu satır geçmişi korumak için silinmemiştir; ayrıca onaylanmamalı ve yayımlanmamalıdır.',
    updated_at=pg_catalog.now()
where id='a900ad09-b1ff-484e-bc74-9776fc8409e6';

update public.jobs
set title='Alüminyum Ustası',
    summary='Lefkoşa''daki iş yerinde tam zamanlı çalışacak alüminyum ustası aranıyor.',
    description='Alüminyum ustası aranıyor. Lefkoşa’daki iş yerimizde tam zamanlı çalışmak üzere, alüminyum doğrama imalatı ve montajında deneyimli bir usta arıyoruz. Başvuru yapmak, ücret ve çalışma koşulları hakkında bilgi almak için bizi arayabilir veya WhatsApp üzerinden yazabilirsiniz.',
    requirements='Alüminyum doğrama, imalatı ve montajında deneyimli olmak.',
    responsibilities='Alüminyum doğrama imalatı ve montajı.',
    job_type='full_time',
    workplace_mode='on_site',
    district='Lefkoşa',
    moderation_note='Kaynak afişte telefon/WhatsApp başvuru hattı 0533 843 18 20 olarak açıkça verilmiştir. İşverenin ticari adı belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='faecc515-03b5-42d9-88d6-d501521f8d91';

update public.jobs
set title='Kafeterya Aşçısı',
    summary='Lefkoşa''daki kafeterya için haftada beş gün, toplam 30 saat aşçı aranıyor.',
    description='Lefkoşa’da bulunan kafeterya bünyesinde aşçı aranıyor. Tavuk ürünleri, hamburger, wrap, salata, Kıbrıs yemekleri ve sulu yemek yapabilen; mutfağı tek başına yönetebilen; hijyen ve gıda güvenliği kurallarına önem veren; temizlik ve mutfak kapanış düzenini sağlayabilen, sorumluluk sahibi ve titiz adaylar aranıyor. Çalışma günleri: haftada 5 gün (toplam 30 saat). Çalışma saatleri: 08.00–14.00. KKTC’de yaşayan, KKTC veya TC vatandaşı adayların başvuruları kabul edilecektir. CV ve varsa referans bilgileri WhatsApp üzerinden gönderilmelidir: 0542 868 51 97 / 0542 851 51 97.',
    requirements='Tavuk ürünleri, hamburger, wrap, salata, Kıbrıs yemekleri ve sulu yemek yapabilmek; mutfağı tek başına yönetebilmek; hijyen ve gıda güvenliği kurallarına önem vermek; temizlik ve mutfak kapanış düzenini sağlayabilmek; sorumluluk sahibi ve titiz olmak. KKTC’de yaşamak ve KKTC veya TC vatandaşı olmak.',
    responsibilities='Mutfak hazırlığı ve yemek üretimi; mutfağın temizliği ve kapanış düzeninin sağlanması.',
    job_type='part_time',
    workplace_mode='on_site',
    district='Lefkoşa',
    moderation_note='Kaynak afişte haftada 5 gün, toplam 30 saat ve 08.00–14.00 saatleri açıkça yer alır. Başvuru için iki WhatsApp numarası verilmiştir. İşverenin ticari adı belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='0d398953-54e4-4221-9361-524cac945c29';

update public.jobs
set title='Grafik Tasarım Uzmanı',
    summary='Mida Gıda Ltd., Lefkoşa ofisi için grafik tasarım uzmanı arıyor.',
    description='Perakende sektöründe hizmet veren şirketimizin Lefkoşa ofisinde istihdam edilmek üzere Grafik Tasarım Uzmanı arayışımız bulunmaktadır.',
    requirements='Grafik Tasarım, Görsel İletişim veya İşletme ile ilgili alanlardan üniversite mezunu olmak; Canva, Photoshop, InDesign ve Illustrator dâhil Adobe Creative Suite programlarında yetkinlik; yapay zekâ destekli görsel ve video hazırlayabilmek; tasarım fikirlerini açıkça ifade edip ekip arkadaşlarıyla paylaşabilmek; tipografi, renk teorisi ve tasarım prensiplerini bilmek; hızlı tempoda birden fazla projeyi verimli yönetip zamanında teslim edebilmek; güncel tasarım trendlerini takip edip projelere entegre edebilmek; İngilizceye yeterli seviyede hâkim olmak. Erkek adayların askerliklerini tamamlamış olması tercih edilir.',
    responsibilities='Marka kimliğiyle uyumlu online grafik ve offline baskı tasarımları; sosyal medya görselleri, mağaza vitrin tasarımları ve reklam grafikleri oluşturmak; pazarlama ekibiyle bütünlüklü görsel konseptler geliştirmek; yazı tipleri, tasarım ilkeleri ve renk şemalarını uygulamak; tasarımlarda marka tutarlılığını korumak; kaliteli işleri zamanında teslim etmek; güncel trendleri araştırıp projelere uygulamak; mağaza teşhir ve görsel iletişim tasarımlarını zamanında hazırlamak; işletmenin belirttiği saat ve kıyafet düzenine uymak; yönetim talimatları ve işbirliği içinde çalışmak.',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Lefkoşa',
    moderation_note='Kaynak paylaşım tarihi 26 Ekim''dir; ilan eski olabileceği için güncel açık pozisyon olduğu işverenden yeniden teyit edilmeden onaylanmamalıdır. Afişte infomida@midagida.com adresine detaylı CV e-postalanması veya 0548 829 71 74 numarasına WhatsApp üzerinden başvurulması istenir. Askerlik şartı erkek adaylar için tercih olarak yazılmıştır.',
    updated_at=pg_catalog.now()
where id='53d8b826-daf2-484d-81c4-f457c17e67ea';

update public.jobs
set title='Mobilya Atölyesi Personeli (Vasıflı / Vasıfsız)',
    summary='Mobilyacıda çalışabilecek vasıflı veya vasıfsız eleman aranıyor.',
    description='Mobilyacıda çalışabilecek vasıflı veya vasıfsız eleman aranıyor.',
    requirements='Vasıflı veya vasıfsız adaylar.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district=null,
    moderation_note='Kaynak paylaşımında işveren adı ve işyeri konumu belirtilmemiştir. 0533 830 26 05 numarası gönderi metninde geçse de WhatsApp/başvuru hattı olarak açıkça etiketlenmemiştir; şirket iletişim alanına aktarılmamıştır. İlan, Prem Danışmanlık tarafından paylaşılmıştır; Prem Danışmanlık işveren olarak tanımlanmamıştır.',
    updated_at=pg_catalog.now()
where id='0485a179-bb18-4da2-bdce-520d20d6eaf3';

update public.jobs
set title='Erkek Kuaförü',
    summary='Viral Hair Club, Girne Merkez''deki salonu için erkek kuaförü arıyor.',
    description='İŞ İLANI – EKİBİMİZE KATILMAK İSTER MİSİN? Girne’de açılacak olan modern ve prestijli salonumuzda, ekibimizi güçlendirecek çalışma arkadaşları arıyoruz. ERKEK KUAFÖRÜ.',
    requirements='Mesleğini seven ve gelişime açık; kişisel bakımına ve hijyene önem veren; ekip çalışmasına uyumlu; tercihen Girne’de ikamet eden.',
    responsibilities='Erkek kuaförlüğü hizmetlerini yürütmek.',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Girne',
    moderation_note='Kaynak afişte başvuru ve iletişim numarası 0542 875 07 89 olarak verilmiştir. Salon konumu Girne Merkez''dir; açık adres belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='518f49f8-9b67-49ab-bd7d-bcf730562060';

update public.jobs
set title='Kuaför Asistanı (Yetiştirilmek Üzere)',
    summary='Viral Hair Club, Girne Merkez''de yetiştirilmek üzere kuaför asistanı arıyor.',
    description='İŞ İLANI – EKİBİMİZE KATILMAK İSTER MİSİN? Girne’de açılacak olan modern ve prestijli salonumuzda, ekibimizi güçlendirecek çalışma arkadaşları arıyoruz. YETİŞTİRİLMEK ÜZERE ASİSTAN.',
    requirements='Mesleğini seven ve gelişime açık; kişisel bakımına ve hijyene önem veren; ekip çalışmasına uyumlu; tercihen Girne’de ikamet eden.',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='on_site',
    district='Girne',
    moderation_note='Kaynak afişte bu pozisyon Erkek Kuaförü pozisyonuyla birlikte ayrı bir açık pozisyon olarak listelenmiştir. Başvuru ve iletişim numarası 0542 875 07 89 olarak verilmiştir. Eğitim süresi ve ücret belirtilmemiştir.',
    updated_at=pg_catalog.now()
where id='d4218088-002b-4c61-85e1-790085f0df37';

update public.jobs
set title='Mobilya ve Alüminyum Ustası',
    summary='Yeni Çağ markalı ilan, mobilya ve alüminyum ustası arandığını belirtiyor.',
    description='Mobilya ve Alüminyum Ustası Aranıyor. Yeni Çağ – Temel İhtiyaçlar.',
    requirements='',
    responsibilities='',
    job_type='unspecified',
    workplace_mode='unspecified',
    district=null,
    moderation_note='Kaynak görselde Yeni Çağ / Temel İhtiyaçlar markası yer alır; işverenin hukuki unvanı ve işyeri konumu belirtilmemiştir. İlan metni/caption içinde 0533 885 23 59 numarası yanında WhatsApp ve ayrıca 0533 880 23 59 numarası yer alır; hangi numaranın hangi başvuru kanalına ait olduğu kesinleştirilmeden iletişim alanına kopyalanmamıştır.',
    updated_at=pg_catalog.now()
where id='11243032-a0bb-445b-bdee-625a1835a06c';

-- Ada Dil explicitly advertises two distinct schedules. Keep the existing part-time
-- job and add the separately advertised full-time role.
insert into public.jobs(
 company_id,created_by,title,slug,summary,description,requirements,responsibilities,
 job_type,workplace_mode,district,status,moderation_note,publication_source
)
select c.id,null,
 'İngilizce Öğretmeni – Tam Zamanlı',
 'ingilizce-ogretmeni-tam-zamanli-ada-dil',
 'Ada Dil, tam zamanlı İngilizce öğretmeni arıyor.',
 'Ada Dil, tam zamanlı İngilizce öğretmeni arıyor. Afişteki açık pozisyon: Full Time İngilizce Öğretmeni. Dersler online veya yüz yüze yürütülebilir.',
 'İngilizce konuşma ve yazma becerisi çok iyi olan mezun veya üniversite öğrencisi bayan eğitimciler.',
 '',
 'full_time','hybrid',null,'pending_review',
 'Kaynak afiş aynı anda Part Time ve Full Time olmak üzere iki ayrı açık pozisyon listeler. Bu kayıt Full Time pozisyonudur. Başvuru afişteki 0548 885 48 48 numarasına CV gönderilerek yapılır.',
 'platform'
from public.companies c
where c.slug='ada-dil'
  and not exists(select 1 from public.jobs j where j.slug='ingilizce-ogretmeni-tam-zamanli-ada-dil');

-- A separate Minareliköy post from a different source account is retained as
-- its own moderation item rather than silently merged into the kitchen post.
insert into public.companies(
 name,slug,verification_status,profile_description,categories,municipality
)
select
 'Minareliköy Şarküterisi (işveren adı ilanda belirtilmemiş)',
 'minarelikoy-sarkuterisi-isveren-adi-belirtilmemis',
 'pending','Minareliköy’de şarküteri personeli arayan, paylaşımda ticari unvanı açıklanmayan işveren.',
 array['Gıda','Şarküteri']::text[],'Lefkoşa'
where not exists(select 1 from public.companies where slug='minarelikoy-sarkuterisi-isveren-adi-belirtilmemis');

insert into public.jobs(
 company_id,created_by,title,slug,summary,description,requirements,responsibilities,
 job_type,workplace_mode,district,status,moderation_note,publication_source
)
select c.id,null,
 'Şarküteri Personeli – Minareliköy',
 'sarkuteri-personeli-minarelikoy',
 'Minareliköy’deki şarküteri için deneyimli personel aranıyor.',
 'Minareliköy’deki şarküterimize deneyimli, yemek ve mezelerden anlayan, temiz, tertipli ve titiz bayan eleman aranıyor. Yer: Minareliköy.',
 'Yemek ve mezeler konusunda deneyimli; temiz, tertipli ve titiz olmak. Kaynak paylaşımında bayan aday tercihi belirtilmiştir.',
 '',
 'unspecified','unspecified','Lefkoşa','pending_review',
 'Bu, Minareliköy’deki diğer mutfak personeli paylaşımından ayrı bir sosyal medya ilanıdır. Kaynaktaki telefon numarası 0533 870 89 91 başvuru kanalı olarak açıkça etiketlenmediğinden aday iletişim alanına aktarılmadı. Bayan aday tercihi istihdam mevzuatı bakımından onay öncesi incelenmelidir.',
 'platform'
from public.companies c
where c.slug='minarelikoy-sarkuterisi-isveren-adi-belirtilmemis'
  and not exists(select 1 from public.jobs j where j.slug='sarkuteri-personeli-minarelikoy');

commit;
