# Runbook: WhatsApp / e-posta üzerinden IBAN ödemeleri

## Üretimde kullanılan iş akışı — 14 Aralık 2026

**İşveren ödemesi web sitesinde alınmaz.** İşveren paket ve süreyi seçer; ödeme talebini
WhatsApp veya e-posta üzerinden iletir. İşletme ekibi gerçek banka/IBAN bilgisini ve
ödeme açıklamasını aynı dış iletişim kanalıyla paylaşır. İşveren banka transferini
kendi bankasında tamamlar ve dekontu veya transfer bilgisini WhatsApp/e-posta ile
iletir. Web sitesinde ödeme formu, banka transferi başlatma veya dekont yükleme adımı
bulunmaz.

Kodun bugün gerçekten yaptığı:
- Paket sayfasındaki `WhatsAppButton`, `EmailButton` ve etkileşimli paket paneli
  yalnızca önceden doldurulmuş WhatsApp / e-posta bağlantısı üretir. Bu tıklamalar
  veritabanına ödeme talebi yazmaz ve uygulama içinde sipariş oluşturmaz.
- `createPaymentConfirmationAction` / `createPaymentConfirmation` adlı eski
  Server Action, doğrulanmış şirket için `payment_confirmations` kaydı oluşturabilir;
  ancak depo genelinde bu Action'ı çağıran bir UI formu bulunmamaktadır. Bu yüzden
  mevcut public paket CTA'ları Admin > Ödemeler kuyruğunu otomatik doldurmaz.
- Admin > Ödemeler sayfası yalnızca `getPendingPayments()` ile önceden
  `payment_confirmations` tablosuna yazılmış kayıtları gösterir. Dış kanalda
  konuşulan her talebin kendiliğinden bu listede göründüğü varsayılmamalıdır.
- Banka hareketi doğrulandıktan sonra, kayıt varsa `admin_confirm_payment` tek
  transaction içinde paket atamasını, bekleyen kaydın silinmesini ve audit kaydını
  gerçekleştirir. Kayıt yoksa doğrulanmış şirkete paket ataması Admin > Paketler
  ekranındaki manuel atama aracıyla yapılabilir; bu işlem ödeme talebi geçmişi
  oluşturmaz, yalnız paket atamasını audit eder.
- Aktivasyon e-postası başarılı paket atamasından sonra best-effort gönderilir;
  e-posta sağlayıcısı arızası başarılı veritabanı transaction'ını geri almaz.

**Süre uyumsuzluğu:** Paket sayfasındaki 1 / 7 / 30 günlük seçim, şu anda ödeme
kayıt şemasında saklanmamaktadır. `admin_confirm_payment` paketin kataloğundaki
`job_duration_days` değerini şirketin atamasına snapshot olarak aktarır. Admin
> Paketler ekranındaki `durationDays` ise şirket paket atamasının bitiş süresini
belirler; ilan başına seçilen 1 / 7 / 30 günlük süreyi değiştirmez. Bu nedenle
farklı süre seçenekleri aynı paket kodu altında satılacaksa, seçilen ilan süresini
ödeme talebinden paket atamasına kadar atomik biçimde taşıyan ayrı bir uygulama
gerekir. Bu bağlantı tamamlanmadan seçilen sürenin otomatik tanımlandığı
söylenmemelidir.

**Önemli:** WhatsApp/e-posta taslağının açılması, veritabanında kayıt oluştuğu veya
paranın alındığı anlamına gelmez. Banka hareketi doğrulanmadan yönetici onayı
verilmemelidir. IBAN bilgileri uygulama loglarına, herkese açık sayfalara veya
aday/işveren profil alanlarına yazılmamalıdır.

## Üretim veritabanı ve kullanılmayan sipariş/kredi yolu

Üretimde eski `payment_confirmations` ve `admin_confirm_payment` yolu kayıtlı ve
mevcuttur. Üretim migration geçmişinde `20261214103000` bulunmamaktadır.
Admin ödeme sayfası bu migration'ın sağladığı `admin_list_payment_review_queue`
ve `admin_list_payment_instruction_versions` RPC'lerine bağımlı olmamalıdır.
Bu yüzden sayfa mevcut WhatsApp/e-posta ödeme kuyruğuyla çalışır; yeni sipariş /
dekont mutabakat ekranı etkinleştirilmez.

`orders`, `payment_submissions` ve kredi defteri tabanlı yeni yol ayrı bir
geliştirme/entegrasyon alanıdır. İşveren tarafındaki WhatsApp/e-posta işleyişinin
yerine geçmez. Bu kredi yolundaki satın alım kredileri, üretimde ilan yayınlama
sisteminin kullandığı `company_job_package_assignments` haklarına bağlanmadan
gerçek ödeme kabulü için kullanılmamalıdır. Dekont yükleme veya uygulama içi
transfer bildirme adımı mevcut ürün akışına eklenmemelidir.

**Migration-ledger notu:** 14 Aralık 2026 tarihli admin hardening çalışmasında
`20261214090000` sürümüne ait bazı DDL nesneleri canlı şemaya yazılmış, ancak
sürüm kaydı `supabase_migrations.schema_migrations` tablosuna eklenmemiştir.
Şema nesneleri ile migration geçmişi senkron değildir. Bu nedenle bu migration
körlemesine tekrar uygulanmamalı; önce nesne bazında inceleme ve kontrollü ledger
uzlaştırması yapılmalıdır. `20261214103000` ise üretim migration geçmişinde yoktur.
Bu kayıtlar uzlaştırılmadan toplu migration deploy çalıştırılmamalıdır.

## Operasyonel kontrol listesi

1. İşverenin şirketinin doğrulanmış olduğunu, seçtiği paket/süreyi ve bekleyen
   ödeme kaydındaki tutarı kontrol edin.
2. IBAN ve ödeme açıklamasını yalnızca doğrulanmış, işletmeye ait kaynaktan alıp
   işverene WhatsApp veya e-posta üzerinden iletin. Hesap bilgisi uydurmayın.
3. İşverenin gönderdiği dekontu banka kanıtı olarak tek başına kabul etmeyin.
   Banka hesabındaki gerçek hareketi; alıcı, tutar, para birimi, tarih ve tekrar /
   iade durumuyla doğrulayın.
4. Yalnız doğrulanan transfer için Admin Panel'de ödemeyi onaylayın. Onay,
   paket ataması ve ödeme talebi temizliği aynı veritabanı transaction'ında
   gerçekleşmelidir. Manuel SQL ile paket hakkı veya bakiye değiştirmeyin.
5. Onay sonrasında paketin şirket için etkin olduğunu kontrol edin. E-posta
   bildirimi başarısız olursa ödeme transaction'ını tekrarlamayın; bildirim
   hatasını ayrı ele alın.

## Olay ve uzlaştırma

Mükerrer ödeme, tutar farkı, yanlış alıcı, iade veya şüpheli yönetici işlemi
görülürse onay vermeyin; banka kayıtlarını ve audit izlerini koruyun. Olayı
güvenlik/operasyon prosedürüne göre inceleyin. Üretimde sahte banka verisi veya
deneme ödemesi oluşturmayın.
