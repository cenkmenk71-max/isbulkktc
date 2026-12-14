# Runbook: WhatsApp / e-posta üzerinden IBAN paket talepleri

## Durum ve ödeme kanalı

Bu runbook, feat/iban-package-request-activation dalında hazırlanan yeni akışı tanımlar. Kod, migration, testler ve production migration geçmişi doğrulanıp bu dal dağıtılmadan canlıda etkin kabul edilmemelidir.

**Ödeme web sitesinde alınmaz.** İşveren / şirket yetkilisi paket ve ilan başına süreyi seçer. Ödeme talebi WhatsApp veya e-posta taslağıyla ekibe iletilir. Ekip, gerçek IBAN ve ödeme açıklamasını özel kanaldan gönderir. İşveren banka transferini kendi bankasında yapar ve dekontu veya işlem bilgisini aynı özel kanaldan iletir. Web sitesinde checkout, kart tahsilatı, IBAN gösterimi veya dekont yükleme bulunmaz.

## Yeni talep akışı

1. İşveren paket sayfasında Tek İlan, Büyüme veya Profesyonel paketini ve ilan süresini (1, 7 veya 30 gün) seçer.
2. Kullanıcı giriş yapmış, aktif ve ilgili şirketin doğrulanmış owner, recruiter veya billing üyesiyse sunucu create_payment_confirmation RPC'sini çağırır. Şirket üyeliği, doğrulama durumu, paket aktifliği, public listing_plans ile operasyonel job_packages kapasite eşleşmesi ve süre yeniden veritabanında doğrulanır.
3. Ücret tarayıcıdan alınmaz. RPC, seçilen süre için listing_plans.price_1 / price_7 / price_30 değerini okur. Paket adı, kodu, eşzamanlı aktif ilan kapasitesi, süre ve tutar ödeme talebi kaydına snapshot edilir.
4. Aynı şirkette aynı paket ve süre için bekleyen bir talep varsa yeni satır açmak yerine mevcut talep numarası döndürülür. Böylece çift tıklama / tekrar gönderim mükerrer talep üretmez.
5. Sonra WhatsApp veya e-posta taslağı; şirket adı, paket, süre, tutar ve IBK-... talep numarasıyla açılır. Kullanıcı mesajı gözden geçirip kendisi gönderir. Hesap/şirket doğrulaması yoksa veya paket ayarları eşleşmiyorsa kayıt oluşturulmadan ekip iletişimine yönlendirilir; ekibin manuel takip etmesi gerekir.
6. Ekip IBAN ve transfer talimatını özel kanaldan iletir. Banka hesabındaki gerçek hareket; alıcı, tutar, para birimi, tarih ve işlem referansıyla doğrulanır. Dekont tek başına ödeme kanıtı değildir.
7. Admin > Bekleyen Ödemeler ekranında talep numarası, şirket, paket, kapasite, ilan süresi ve tutar karşılaştırılır. AAL2 doğrulamalı admin, banka ekstresindeki işlem/referans numarasını girip ödemeyi onaylar. Aynı banka referansı ikinci bir ödemede kabul edilmez.
8. admin_confirm_payment tek transaction içinde mevcut şirket paket atamasını kapatır, seçilen kapasite ve süre snapshot'ıyla yeni atamayı oluşturur, ödeme talebini confirmed olarak işaretler ve audit kaydı yazar. Talep satırı silinmez; geçmişte kalır.
9. Reddedilen transferler için gerekçe zorunludur. admin_reject_payment_confirmation talebi rejected olarak işaretler; geçmiş ve audit izi korunur.
10. Onaydan sonra şirketin kayıtlı e-posta adresine best-effort aktivasyon e-postası gönderilir. E-posta hatası başarılı veritabanı aktivasyonunu geri almaz. Aynı aktivasyon için e-posta idempotency anahtarı talep ID'sine bağlıdır.

## Hakların anlamı

Büyüme paketi “ömür boyu üç kredi” anlamına gelmez; aynı anda en fazla üç aktif ilan kapasitesidir. Profesyonel için kapasite beş, Tek İlan için birdir. Seçilen 1/7/30 gün ise bu atamayla oluşturulacak yeni ilanların her birinin yayın süresidir. Süresi dolan ilan aktif kapasiteden çıkınca şirket, ataması geçerliyse yeni bir ilan yayınlayabilir.

Üretim veritabanında daha önce job_packages kodları single-listing, growth, professional, enterprise; public listing_plans kodları ise tek-ilan, buyume, profesyonel, kurumsal olarak duruyordu. Yeni migration, çakışma yoksa operasyonel paket kodlarını public katalogla eşleştirir; paket UUID'leri değişmediğinden mevcut şirket atamalarının ilişkileri korunur. Aynı eski ve yeni kod bir arada varsa migration sessizce devam etmez, manuel uzlaştırma ister.

## Yayın öncesi zorunlu kontroller

- Admin > Paketler altında şu operasyonel kayıtların aktif ve doğru kapasitede olduğunu doğrulayın: tek-ilan = 1, buyume = 3, profesyonel = 5. Migration mevcut job_packages kayıtlarını isim olarak eşleştirir; eksik operasyonel paketleri kendi kendine uydurmaz.
- Public yönetilen katalogdaki fiyatlar listing_plans satırlarından okunur. Aynı kodda kapasite uyuşmazlığı varsa sipariş RPC'si fail-closed davranır; şirket için otomatik talep oluşturulmaz.
- Production'da admin hardening nesneleri incelendi; eksik kalan toplu aday içe aktarma doğrulamaları kontrollü migration ile tamamlandı. Uygulanan migration production ledger'da `20261214165043_v4_admin_console_hardening` olarak kayıtlıdır ve repo dosyası aynı sürüm numarasını kullanır.
- Önceki `v4_remove_ambiguous_apply_to_job_overload` migration'ı production'da `20261212112550` sürümünde zaten uygulanmıştı; repo dosya adı bu sürümle hizalanmıştır.
- `20261214103000_v4_admin_payment_console` sipariş/dekont ekranına aittir ve mevcut WhatsApp/e-posta IBAN akışı tarafından kullanılmaz. Bu migration production'a uygulanmamalıdır; admin ödeme sayfası `payment_confirmations` kuyruğunu kullanır.
- `20261214133000_v4_manual_package_request_flow` production'da henüz uygulanmamıştır. Merge ve CI sonrasında yalnız bu migration kontrollü uygulanmalı, migration ledger dosya sürümüyle birebir hizalanmalı; toplu `db push` çalıştırılmamalıdır.
- Önce izole QA projesinde migration, pgTAP, typecheck, unit ve E2E kontrolleri çalıştırılmalıdır. QA'nın şema/migration seti production ile birebir aynı kabul edilmemelidir.
- Gerçek banka hareketi doğrulanmadan onay verilmemelidir. Admin işlemleri elle SQL ile değil, AAL2 korumalı admin ekranından yürütülmelidir.

## Olay ve uzlaştırma

Mükerrer banka referansı, tutar farkı, yanlış alıcı, iade veya şüpheli admin işlemi varsa onay vermeyin; banka kayıtlarını ve audit izlerini koruyun. Aynı ödeme için yeni talep açmak yerine mevcut talep numarasıyla geçmişi inceleyin. Üretimde sahte banka verisi veya deneme ödemesi oluşturmayın.
