# Runbook: V4 IBAN sipariş ve ödeme mutabakatı

## Gerçek durum — 14 Aralık 2026

**Yeni IBAN ödeme akışı üretimde henüz kullanıma hazır değildir.**

Üretim Supabase şemasında `orders`, `payment_submissions`,
`payment_instruction_versions`, `payment_reconciliations`, kredi defteri
tabloları ve ilgili sipariş/ödeme RPC'leri mevcuttur. Ancak 14 Aralık 2026
incelemesinde `orders`, `payment_submissions` ve aktif ödeme talimatı
sürümü sayıları sıfırdı. Gerçek alıcı, banka ve IBAN bilgileri ürün sahibi
tarafından doğrulanıp girilmemiştir.

Bu PR, yönetim konsoluna MFA korumalı banka talimatı sürüm yönetimi ve
transfer inceleme kuyruğu ekler. PR henüz `main` dalına alınmamış ve
üretime dağıtılmamıştır.

**Üretim şeması notu:** 14 Aralık 2026 tarihli bu çalışma sırasında ilk
admin hardening SQL değişikliklerinin bir bölümü canlı şemaya yazılmıştır:
`talent_pool_entries` üzerinde FORCE RLS, `talent_pool_entries_read_admin`
politikası, `admin_delete_talent_pool_entry` RPC'si ve Hebrew içerik RPC
doğrulamaları canlıda görüldü. Ancak `supabase_migrations.schema_migrations`
tablosunda `20261214090000` kaydı bulunmadı. Bu nedenle şema nesneleri
migration geçmişiyle senkron değildir ve dağıtım operatörü tarafından
migration-ledger reconciliation yapılmadan otomatik migration çalıştırması
başlatılmamalıdır. Bu çalışma sırasında ödeme konsolu migration'ı
`20261214103000` canlı şemaya uygulanmadı.

### Bilinen entegrasyon engeli

Yeni mutabakat RPC'si kabul edilen transferi `credit_accounts` ve
`credit_ledger_entries` tablolarına atomik olarak işler. Buna karşın,
mevcut ilan yayınlama akışı hâlâ `company_job_package_assignments` ve
`job_packages` üzerinden ilan hakkı kontrol eder. Satın alınan kredi
bakiyesini ilan yayınlama hakkına dönüştüren/harcayan entegrasyon henüz
tamamlanmamıştır.

Bu nedenle yeni IBAN konsolunda transferi **kabul etme** işlemi uygulama
katmanında ve kullanıcı arayüzünde kapalıdır. Transferi incelemeye alma ve
gerekçeli ret akışları kullanılabilir; kabul kararı, kredi/ilan hakkı
entegrasyonu ve uçtan uca testleri tamamlanmadan açılmamalıdır. Veritabanında
bulunan alt seviye mutabakat RPC'sinin varlığı, uygulama akışının üretimde
güvenli biçimde kabul yapabildiği anlamına gelmez.

Eski `payment_confirmations` tablosu ve
`admin_confirm_payment(_confirmation_id)` RPC'si ayrı bir legacy akışıdır;
bu RPC paket atamasını ve onay kaydının silinmesini tek transaction içinde
yapar. Yeni IBAN siparişleriyle karıştırılmamalıdır.

## Kullanıma açılmadan önce zorunlu kapılar

1. İşletme sahibi; gerçek yasal alıcıyı, banka adını, hesap/IBAN bilgisini,
   para birimini, fiyatları, transfer son tarihini, iade ve itiraz koşullarını
   yazılı olarak doğrulamalıdır. Bilinmeyen banka veya hesap bilgisi
   varsayılamaz.
2. Yeni `orders`/credit akışı ilan yayınlama ve kredi tüketme mekanizmasına
   bağlanmalı; satın alınan kredi doğru şirkete, doğru paket snapshot'ına ve
   süreye göre kullanılabilmelidir.
3. Aynı siparişe birden fazla bildirim, aynı banka referansının farklı
   siparişlerde kullanılması, tutar/para birimi uyuşmazlığı, üçüncü kişi
   ödemesi, fazla/eksik ödeme, süre aşımı, iade ve tekrar denemeleri için
   açık iş kuralları doğrulanmalıdır.
4. Dekont yükleme devreye alınacaksa özel Storage bucket, sahiplik kontrolü,
   indirme yetkisi, zararlı dosya taraması/karantina ve saklama-silme
   yaşam döngüsü ayrıca tamamlanmalıdır. Şu an mevcut form dekont dosyası
   yüklememektedir.
5. AAL2, RLS/grant, tek transaction, idempotency, ledger/bakiye mutabakatı,
   audit redaksiyonu ve çift onay senaryoları pgTAP/integration testlerinde
   geçmelidir.
6. Employer checkout akışı; sipariş oluşturma, sürümlenmiş banka talimatı
   gösterme ve transfer bildirimi adımlarıyla gerçek uçtan uca bağlanmalıdır.
   DAL fonksiyonlarının mevcut olması, public işveren arayüzünün bağlı
   olduğu anlamına gelmez.
7. Üretim migration'ı yalnız PR incelemesi, CI, staging doğrulaması ve
   açık dağıtım onayı sonrasında uygulanmalıdır.

## Operasyonel inceleme prosedürü

- Kullanıcının beyan ettiği dekontu veya transfer referansını banka kanıtı
  olarak kabul etmeyin.
- İlgili siparişi, siparişe sabitlenmiş banka talimatı sürümünü ve şirket
  üyeliğini doğrulayın.
- Banka ekstresinde gerçek hareketi; alıcı hesabı, tutar, para birimi,
  zaman ve tekrar/refund durumuyla karşılaştırın.
- İncelemeyi başlatın. Tutar veya para birimi siparişle uyuşmuyorsa kabul
  etmeyin; ret/ek bilgi kararını gerekçeyle kaydedin.
- Para ve banka verilerini uygulama loglarına veya serbest biçimli destek
  notlarına kopyalamayın. Audit kaydında yalnız gerekli kimlik ve karar
  metaverisi bulunsun.
- Kabul ancak kredi/ilan hakkı entegrasyonu tamamlandıktan sonra açılmalıdır.
  Açıldığında tek transaction; kilit, durum kontrolü, banka referansı
  benzersizliği, idempotency, ledger hareketi, bakiye, sipariş durumu ve
  audit kaydını birlikte commit etmelidir. Hata olursa tüm işlem rollback
  olmalıdır. Elle bakiye güncellemesi yapılmamalıdır.

## Olay ve uzlaştırma

Mükerrer referans, tutar farkı, sipariş/ledger/bakiye uyuşmazlığı veya
şüpheli yönetici işlemi görülürse yeni kabul kararlarını kapalı tutun;
kanıtları değiştirmeyin ve güvenlik olay müdahale prosedürünü izleyin.
Ledger yeniden hesaplamasını salt okunur bir raporla yapın. Üretimde
deneme işlemi, sahte banka verisi veya manuel SQL düzeltmesi yapmayın.
