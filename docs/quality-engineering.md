# isbulKKTC — bütünleşik kalite ve gerçek kullanıcı denetim sistemi

Bu belge Kilo Code ajanının yalnızca kaynak kodu okumakla kalmayıp, gerçek tarayıcı etkileşimleriyle kullanıcı deneyimini doğrulamasını; ardından kod, veri tabanı, görsel, erişilebilirlik, performans ve dağıtım katmanlarında kanıtlı hata bulup düzeltmesini tanımlar.

Tek bir araç bütün sistemi doğrulayamaz. Her katman kendi uzman aracıyla incelenir; sonuçlar aynı bulgu kaydında birleştirilir.

## 1. Araç birleşimi ve görevleri

| Katman | Kanonik araç | Depodaki durum | Kanıtladığı şey |
|---|---|---|---|
| Gerçek tarayıcı / imleç | Resmî Playwright MCP + Chrome/Edge Browser Extension + vision | Kilo yerel MCP ayarı eklenmeli; CLI skill mevcut | Kullanıcının onayladığı gerçek sekmede pointer move/click/drag/hover, oturumlu gezinme, ekran görüntüsü |
| Tekrarlanabilir E2E | @playwright/test | Kurulu; bun run test:e2e | Kritik aday/işveren/yönetici akışlarının tekrarlanabilir doğrulaması |
| Görsel regresyon | tests/visual/run-visual.ts + Sharp piksel farkı | Kurulu; bun run test:visual | Referans görüntüye göre gerçek piksel farkı ve hata görselleri |
| Erişilebilirlik | @axe-core/playwright | Kurulu; tests/e2e/accessibility.spec.ts | Otomatik WCAG taraması; manuel klavye/ekran okuyucu incelemesinin yerine geçmez |
| Birim / güvenlik / entegrasyon | node:test, ESLint, TypeScript | Kurulu | İş kuralları, şema, tipler, sınırlar, doğrulama ve servis davranışı |
| PostgreSQL / Supabase | Yerel Supabase CLI + pgTAP + Supabase MCP | Kurulu; hosted MCP feature grupları doğrulanmalı | Şema, RLS, grant, RPC, trigger, Storage, migration, Auth, veri bütünlüğü |
| CI | GitHub Actions | Kurulu; PR'da static + database + dört E2E shard + required aggregator | Testlerin her PR'da tekrarlanması ve tek zorunlu kalite kapısı |
| Dağıtım / çalışma zamanı | Vercel MCP + Cloudflare MCP | Resmî sunucular tanımlı; OAuth kapsamı ayrıca doğrulanmalı | Aktif deployment, runtime log, DNS/WAF/cache ve origin davranışı |
| Performans / SEO laboratuvarı | Lighthouse CI 0.16.1 | Production build üzerinde PR CI'da 3 public route × 3 run, mobil profil; private GitHub Actions artifact | Performans, accessibility, SEO ve best-practices lab raporu; başlangıç eşikleri warning |
| Üretim hata izleme | Vercel runtime logs; Sentry ancak ayrıca seçilip entegre edilirse | Sentry bağlantısı doğrulanmadı | Gerçek kullanıcı hataları, stack trace, sürüm/deployment korelasyonu |

### Araç seçimi ilkeleri

- Kilo arayüzündeki gerçek kullanıcı tarayıcısına erişim için Playwright MCP Browser Extension birincil yoldur. İzole tarayıcıyı yalnız gerçek oturum gerekmeyen testlerde kullan.
- Mouse/pointer gerektiren kontroller için vision capability kullan; normal butonlarda önce erişilebilir role/name locator kullan. Bu ikisini birlikte kullanmak hem görsel hit-target hem de semantik erişilebilirlik doğrulaması sağlar.
- Playwright MCP etkileşimli keşif ve gerçek browser oturumu içindir. Playwright Test tekrar çalıştırılabilir regresyon ve CI içindir. Biri diğerinin yerine geçmez.
- Depoda aynı işi yapan başka bir browser/test framework'ü ekleme. Cypress, Puppeteer, Jest veya ikinci browser MCP ancak somut ve kanıtlanmış bir boşluk varsa eklenebilir.
- Lighthouse CI, her PR'da production build üzerinde mobil baseline üretir. İlk kararlı raporlar incelenmeden warning seviyesindeki eşikler error seviyesine yükseltilmemelidir. Desktop ölçümü ayrı bir takip kapsamıdır.
- Sentry yalnız Vercel loglarının karşılamadığı üretim hata görünürlüğü ihtiyacı kanıtlanırsa eklenmelidir. Ek servis eklemek tek başına kalite sağlamaz.
- Supabase canlı MCP erişimi; yerel pgTAP ve sentetik test verisinin yerine geçmez. Canlı veritabanında test kullanıcıları/işlemleri üretme.

## 2. Kilo Code Playwright MCP — gerçek kullanıcı arayüzü ve pointer

**Fare/imleç kapsamının teknik sınırı:** `browser_mouse_move_xy`,
`browser_mouse_click_xy`, `browser_mouse_drag_xy` ve ilgili vision araçları,
gerçek sekmede Playwright'ın koordinat tabanlı tarayıcı mouse/pointer
olaylarını üretir. Böylece CSS `:hover`, pointer/mouse event handler'ları,
hit-area, sürükle-bırak ve canvas etkileşimleri sınanabilir. Bu, bilgisayarın
fiziksel işletim sistemi faresini hareket ettirdiği veya gerçek donanım/touch
olaylarını test ettiği anlamına gelmez. Native OS dosya pencereleri, sistem
diyalogları, sürücü davranışı ve gerçek cihaz dokunuşu ayrı doğrulama ister.
Raporlarda bunu "Playwright koordinatlı browser pointer testi" olarak adlandır;
fiziksel fare testi diye sunma.

Resmî belgeler:
- Kilo MCP yapılandırması: https://kilo.ai/docs/automate/mcp/using-in-kilo-code
- Playwright Browser Extension: https://playwright.dev/mcp/configuration/browser-extension
- Playwright capabilities: https://playwright.dev/mcp/capabilities
- Playwright vision mode: https://playwright.dev/mcp/vision-mode

Kilo projesinin mevcut .kilo/kilo.jsonc dosyasındaki top-level mcp nesnesine aşağıdaki server kaydı eklenmelidir. Var olan GitHub, Supabase, Vercel, Cloudflare ve Context7 kayıtları korunmalıdır:

~~~jsonc
"playwright": {
  "type": "local",
  "command": [
    "cmd", "/c", "bunx", "@playwright/mcp@0.0.86",
    "--extension",
    "--caps=network,storage,testing,vision,pdf,devtools"
  ],
  "enabled": true,
  "timeout": 120000
}
~~~

- @playwright/mcp sürümü 0.0.86 olarak sabitlenmiştir; unpinned latest kullanma. Kilo config dosyası .gitignore nedeniyle yereldir; repoya ekleme.
- Resmî Playwright Browser Extension, kullanıcının açık Chrome/Edge sekmelerine bağlanır ve onaylanan tarayıcı profilinin login oturumunu, cookie'lerini ve browser extension'larını kullanır. Kilo MCP'ye bağlanırken yalnız görev için gereken sekme/sekme grubuna erişim onaylanmalıdır.
- Extension'ı agent'ın gerçekten kullanacağı Chrome veya Edge profiline yükle. Kilo MCP'yi yeniden yükle ve Playwright sunucusunun connected/ready olduğunu; browser_navigate, browser_tabs, browser_snapshot, browser_click, browser_hover, browser_take_screenshot ve browser_mouse_* araçlarının geldiğini doğrula.
- vision ile browser_mouse_move_xy, browser_mouse_click_xy, browser_mouse_drag_xy, browser_mouse_down, browser_mouse_up ve browser_mouse_wheel araçları kullanılabilir. İmleçle gerçek hover, pointer hit-area, drag/drop, grafik/harita, özel widget ve canvas/WebGL alanlarını test et.
- network, kontrollü ağ senaryoları ve request interception; testing, browser assertions ve locator üretimi; devtools, trace/video/action recording; pdf, PDF çıktısı; storage, cookie/localStorage/sessionStorage yönetim araçları sağlar.
- Full toolset ihtiyacı nedeniyle storage capability etkin olabilir; ancak bu, gerçek oturumun dışarı aktarılmasına izin vermez. Cookie, bearer token, local/session storage değeri veya storage-state dosyası okunmamalı, yazdırılmamalı ya da repoya kaydedilmemelidir. Storage araçlarını yalnız testin açıkça gerektirdiği, sentetik ve izole oturumlarda kullan.
- Gerçek imleç ve hover animasyonlarının değerlendirilmesi için MCP görünür/foreground browser ile çalışmalıdır. Kullanıcı özellikle arka plan istemedikçe --background ekleme; arka plan sekmeleri animasyon ve timer davranışını değiştirebilir.
- Browser extension kullanıcının var olan oturumuna erişim verdiği için başka kişisel sekmeleri açma veya inceleme. Üretimde public/read-only gezin; değişiklik yapan akışları local/preview ve sentetik hesaplarda çalıştır.

## 3. Denetim başlamadan önce kapsam çıkarımı

Her denetimde şu envanterleri güncel kaynaktan çıkar:

1. Tüm locale ve route listesi; public, candidate, employer, company-admin ve platform-admin alanları.
2. Her route'taki görünür ve koşullu etkileşimler: button, link, icon button, menu, dropdown, tab, accordion, filter, sort, select, checkbox, radio, input, textarea, form, modal, drawer, pagination, upload, download, map, chart, canvas.
3. Her etkileşimin hedef davranışı, gerekli rolü, server-side karşılığı ve kalıcı veri/yan etki ihtiyacı.
4. Her önemli veri alanının kaynağı: UI → form/schema → server action/route → DAL → Supabase table/RPC/trigger/Storage → dış servis/outbox.
5. Test kullanıcıları, fixture'lar ve seed kapsamı. Gerçek müşteri/kandidat/ödeme verisi fixture olarak kullanılmaz.
6. CI workflow'ları, deployment ortamları, env değişken adları (değerleri değil) ve production/preview ayrımı.

Eksiksiz route/control envanteri üretmeden “site tamamen test edildi” deme.

### İzlenebilirlik ve kapsam kanıtı

Her route/locale/rol/viewport kombinasyonunu bir kapsama kaydına bağla. Her
kontrol için en az şu alanları sakla: route, locale, rol, viewport, görünürlük
koşulu, kontrol türü, erişilebilir ad, beklenen sonuç/yan etki, test yöntemi
(semantic locator veya koordinat pointer), kanıt bağlantısı/artefact kimliği,
sonuç ve not-run gerekçesi. Durumlar `passed`, `failed`, `blocked`,
`not-run` ve `not-applicable` olarak ayrı tutulmalıdır; test edilmemiş bir
kontrolü örtük biçimde passed sayma. Dinamik/koşullu kontrollerin hangi state'te
ortaya çıktığını kaydet. Tek bir route ekran görüntüsü, tüm akışın veya tüm
rollerin test edildiğini kanıtlamaz.

## 4. Gerçek kullanıcı gibi fare ve klavye testi

### Mouse/pointer senaryosu

Her ilgili route ve viewport'ta:

- Sayfayı gerçek browser'da aç; ilk render, hydration ve gerekli veri yüklemesini bekle.
- Normal etkileşimli kontrolleri önce accessibility snapshot'tan role/name locator ile bul.
- Hover hedeflerinde imleci gerçek koordinatla hedefin üzerine götür; hover öncesi/sonrası screenshot al. Tooltip, renk/opacity/underline/scale, menu açılması ve hit-area değişimini doğrula.
- Accessibility snapshot'ta olmayan ikon, özel canvas ve görsel hedeflerde screenshot üzerinden koordinat belirle; pointer move/click/drag uygula ve sonucu yeni screenshot ile doğrula.
- Tıklama hedefinin görsel merkezi dışında kenar bölgelerini de dene; padding, overlay, z-index, pointer-events ve küçük hit-area sorunlarını tespit et.
- Dropdown/menu için açma, seçenek hover, seçme, dışarı tıklama, Escape ve klavye gezinmesini dene.
- Form kontrollerinde boş, geçersiz, uzun, unicode/RTL ve geçerli sentetik değerleri dene. Submit sonrasında loading, hata, başarı, tekrar submit ve back/refresh davranışını doğrula.
- Pagination, filter ve sort kombinasyonlarında URL/search params, sonuç sayısı, empty state ve reset davranışını doğrula.
- Upload/download akışlarını sentetik dosyalarla test et. Yetkisiz kullanıcı erişiminin reddedildiğini de dene.
- Responsive viewport'larda pointer hedeflerinin viewport dışına taşmadığını, sticky/fixed öğelerin kritik kontrolleri kapatmadığını dene.
- Focus ring, Tab/Shift+Tab, Enter/Space, Escape ve yön tuşu davranışını ayrıca doğrula.

### Kontrol başına kabul

Her kontrol için en az bir beklenen sonuç olmalı: URL değişimi, menu/panel açılması, alan değeri değişimi, filtrelenmiş sonuç, görünür validasyon, loading→success/error geçişi, yetkili kaynak değişikliği veya açıkça beklenen no-op.

Yalnız “tıklanabiliyor”, DOM'da bulunuyor veya 200 döndü diye işlevsel kabul etme. Yan etki varsa beklenen DB/API sonucu ve yetkisiz aktörün reddi kanıtlanmalıdır.

## 5. Rol ve iş akışı matrisi

| Rol | Olumlu testler | Olumsuz / sınır testleri |
|---|---|---|
| Anonim ziyaretçi | Public sayfalar, arama, locale, ilan/şirket detayları, kayıt/giriş akışları | Private profile/CV/application erişimi, admin URL ve RPC |
| Candidate | Profil, CV yükle/indir/sil/sırala, ilan ara/filtrele/kaydet/başvur, başvuru takibi | Başkasının CV'si/profili/başvurusu, kendi ilanına başvuru, duplicate apply, suspended account |
| Employer / company member | Şirket kapsamı, ilan oluştur/draft/publish, başvuruları görme ve izinli yönetim | Başka şirket verisi, üye olmayan şirket, yetkisiz ilan/başvuru değişimi |
| Company admin | Üye/şirket yetkileri ve şirket içi yönetim | Global platform admin yetkisi, başka şirketin üyeliklerini düzenleme |
| Platform admin | Onay/moderasyon, paket/ilan hakkı, ödeme kanıtı uzlaştırma, yönetim konsolu | Admin olmayan kullanıcı, sahte client role/actor, MFA/reauth atlatma |

### Candidate akışları

- Kayıt/giriş/e-posta doğrulama/OAuth/şifre sıfırlama/oturum yenileme/çıkış.
- CV yükleme, MIME ve boyut doğrulama, private Storage, listeleme, rename/delete/order, signed/authorized download.
- CV parse/AI önerisini inceleme; kullanıcının açık onayı olmadan profili overwrite etme.
- Profil bölümleri, public/private görünürlük, locale, save/refresh/back.
- İlan arama, filtre/sıralama/sayfalama, ilan detayı, başvuru, duplicate/retry ve durum takibi.
- Bildirimler, saved jobs ve destek akışları.

### Employer ve company akışları

- Şirket oluşturma, doğrulama başvurusu, üye daveti/rol değişikliği/üyelikten çıkış.
- Paket seçimi ve manuel banka transferi talimatları/ödeme bildirimi/kanıt yükleme.
- Admin reconciliation onayı sonrası kredi/ilan hakkının tek sefer ve atomik atanması.
- İlan taslak, yayın, süre, düzenleme, kapatma, moderation ve limit kontrolleri.
- Başvuru listesi, aday detayına erişim ve CV indirme yetkisi.

### Admin akışları

- MFA, platform admin gate, company/job/payment/content review.
- Ödeme mutabakatı ve ledger idempotency.
- Admin RPC, audit log ve actor identity.
- Yetkisiz rolün aynı route/action/RPC'ye doğrudan erişim denemesi.

Bu projede ödeme modeli manuel banka transferidir; canlı ödeme veya gerçek kullanıcıya entitlement vermek bir test adımı değildir.

## 6. Supabase / PostgreSQL / veri bütünlüğü denetimi

Her veri değişikliğini yalnız UI'dan değil, aşağıdaki katman zinciriyle doğrula:

- Şema: table/view/materialized view, column type/nullability/default, PK/FK, unique/composite unique, check/exclusion, generated column, enum, cascade ve timestamp.
- Migration: repo migrations ↔ generated Database types ↔ application code ↔ live migration history. Uygulanmamış migration'ı production'da var sayma.
- RLS: enabled/forced, policy command/role/USING/WITH CHECK, permissive OR bileşimi ve anon/authenticated/owner/unrelated/company member/company admin/platform admin/service_role matrisi.
- Grants: schema/table/column/sequence/function EXECUTE, PUBLIC/anon/authenticated/service_role ve default privileges. RLS tek başına yeterli değildir.
- RPC: SECURITY DEFINER/INVOKER, owner, full signature, SET search_path, schema-qualified object, input validation, role checks, output minimization ve grants.
- Trigger: event/order, recursion, transactional side effect, duplicate processing, error handling.
- Storage: bucket privacy, object path ownership, file signature/MIME/size, signed URLs, delete lifecycle, retention ve authorization.
- Auth: provider/callback/redirect/session/JWT claims/metadata/ban/suspend/MFA/email confirmation ve profile provisioning.
- Realtime/outbox/Edge Functions: topic authorization, JWT, signature, CORS, retry, timeout, idempotency ve redacted logs.
- Concurrency: duplicate application, credit assignment, payment reconciliation, job publish, retry, race conditions, transaction atomicity ve ledger.
- Types: generated Supabase types ile gerçek live schema'nın farkı; any/unchecked cast ve Zod/server validation tutarlılığı.
- Advisors: security/performance output'u kanıt ipucu olarak kullan; uyarıyı otomatik exploit sayma, intentional public RPC'yi blanket revoke etme.
- Canlı DB sorgularında metadata, policy, schema ve gerekli aggregate dışında geniş veri export etme. CV, PII, mesaj, payment proof, credential ve tüm user tablosunu sorgulama/export etme.
- Production'da migration/DDL/DML, policy, bucket, Auth, Edge Function ve secret değişikliği ancak görev açıkça o canlı değişikliği kapsıyorsa yapılır. Testler local/preview/synthetic ortamda yapılır.

## 7. Görsel, responsive ve erişilebilirlik

- Pixel regression: tests/visual/run-visual.ts ve baseline karşılaştırması. Screenshot karşılaştırması DPR/viewport/font/image hazır olduktan sonra yapılmalı.
- Baseline update bir düzeltme kanıtı değildir. Önce görsel değişiminin amaçlı olduğunu doğrula; sonra baseline'ı güncelle ve diff'i gözden geçir.
- Accessibility: axe-core WCAG 2.2 AA testleri; gerçek keyboard nav, focus order/visibility, labels, visible text/accessible name uyumu, contrast, target size, RTL ve reduced motion manuel/otomatik testleri.
- Responsive: dar mobil, normal mobil, tablet, dizüstü ve geniş masaüstü. Overflow, sticky/fixed overlap, drawer/toolbar, table/card dönüşümü, touch/pointer hedefleri.
- Locale: uygulama yönlendirmesi ve veritabanı alanları TR/EN/RU/EL/FA/DE/HE için tanımlıdır; Hebrew katalogdaki 1.920 metin anahtarının 870'inde (yaklaşık %45,3) İbranice karakter bulunur. Public/account metinleri genişletilmiştir ancak admin arayüzü ve tüm yönetilen içerik tam çevrilmediğinden Hebrew hâlâ ayrı kabul kapısıdır. Farsi ve Hebrew RTL; locale routing, form alignment, font fallback, punctuation, number/date ve metadata kontrol edilir.
- Görsel review'da marka asset'leri, gerçek metin, tasarım token'ları ve referans kompozisyonu korunur; uydurma içerik veya sahte logo eklenmez.

## 8. Performans, SEO ve üretim görünürlüğü

### Mevcut

- CI adımı: `bun run build` ardından `bun run test:lighthouse`; üç public route, route başına üç ölçüm, mobil profil, median assertion ve private `.lighthouseci/` artifact.


- docs/performance-budget.md içindeki V4 Core Web Vitals hedefleri birer hedeftir; ölçüm sonucu değildir.
- Playwright E2E, visual regression ve CI'da production standalone build mevcut.
- Vercel/Cloudflare MCP kullanılabiliyorsa deployment SHA, logs, domain/cache/WAF/origin davranışı doğrulanır.

### Eksik / doğrulanması gereken

- İlk Lighthouse baseline henüz ölçülüp onaylanmadı; kategori eşikleri bilinçli olarak yalnız warning üretir.
- Web Vitals alan verisi, Lighthouse lab skoru ile karıştırılmamalı.
- Search Console/GA4 bağlantısı, consent gating ve gerçek property erişimi bağlantı kontrolüyle doğrulanmalı; key var diye servis erişimi varsayılmamalı.
- Sentry projede/bağlantılarda doğrulanmamıştır. Vercel runtime logs yeterli değilse ve kullanıcı hesabı varsa Sentry MCP/SDK ayrı onaylı iş olarak eklenebilir; ikinci bir logging sistemi gereksiz yere kurulmaz.

Lighthouse CI ölçümü production build'de local Supabase test stack'iyle çalışır. Üç public route üç kez ölçülür; median sonuç ve HTML/JSON raporları `.lighthouseci/` altında üretilir ve 7 gün saklanan private GitHub Actions artifact olarak yüklenir. Bu job mobil lab koşuludur; CrUX/Search Console field p75 verisinin yerine geçmez. İlk raporları inceleyip runner kararlılığı ve route farklarını ölçmeden warning eşiklerini error yapma.

## 9. Güvenli test verisi ve gerçek kullanıcı koruması

- Aktif kullanıcı oturumundaki ekran görüntüsü, accessibility snapshot, video,
  trace, network payload ve indirilen dosyalar kişisel/özel veri içerebilir.
  Bunları genel loga, PR'a, issue'ya veya repoya koyma; mümkünse sentetik
  hesapla yeniden üret, zorunlu kanıtı minimize et ve hassas alanları maskele.
- Mutasyon gerektiren testler yalnız local/preview ortamında ve sentetik test hesaplarıyla çalışır.
- Production'da public/read-only tarama dışında işlem yapma; gerçek hesapla başvuru, ilan yayınlama, ödeme uzlaştırma, e-posta gönderme, veri silme veya üyelik değiştirme yok.
- Browser extension oturumunu yalnız kullanıcının onayladığı sekmelerde kullan; başka hesap/kişisel sekmeleri tarama.
- Cookie, bearer token, auth state, service role, API key ve .env değerlerini görüntüleme/çıktılama/raporlama.
- Test kayıtları benzersiz prefix ve cleanup planıyla oluşturulur; cleanup'ın yalnız o teste ait sentetik kayıtları hedeflediğini doğrula.
- Başarısız test sonrası tekrarda duplicate side effect oluşturmamak için idempotency/cleanup doğrula.

## 10. Bulgu formatı ve düzeltme çevrimi

Her bulgu şu alanları içermelidir:

- ID ve kısa başlık.
- Severity: P0 kritik, P1 yüksek, P2 orta, P3 düşük.
- Confidence: confirmed, likely, possible, not verified.
- Ortam/commit/route/locale/viewport/rol.
- Tekrarlanabilir adımlar.
- Beklenen davranış ve gerçek davranış.
- UI screenshot/video/trace yolu; console/network kanıtı; API/server/DB kanıtı.
- Etkilenen kullanıcı/veri/güvenlik/iş etkisi.
- Kök neden (doğrulanmışsa).
- Önerilen en dar düzeltme.
- Gerekli regression test.
- Düzeltme sonrası aynı kanıtla pass/fail sonucu.

Düzeltme istenmişse:
1. Önce neden ve etkiyi doğrula; geniş refactor yapma.
2. En dar güvenli kod/SQL/UI değişikliğini yap.
3. Regression test ekle veya mevcut testte boşluğu kapat.
4. Lint/type/unit/security/integration/pgTAP/E2E/visual/a11y gibi ilgili katmanları çalıştır.
5. Gerçek browser'da imleçle tekrar dene.
6. Diff'i ve credential scan'i kontrol et.
7. Yalnız gerçekten çalıştırılmış testleri passed diye raporla.

Bir araç başarısız olduysa ilgili kapsam not-run/unverified olur. Mock, static grep, DOM snapshot veya production metadata query gerçek kullanıcı akışı testinin yerine geçmez.
