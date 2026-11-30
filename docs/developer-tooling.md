# D: sürücüsündeki proje geliştirme araçları

Bu kurulum VS Code/Copilot ve Kilo Code için depo kapsamlı araç rehberidir.
Küresel VS Code profiline, kullanıcı MCP yapılandırmasına, sistem PATH'ine veya
kullanıcı sırlarına dokunmaz. Yetkili ürün mimarisi hâlâ
[`architecture-v4.md`](./architecture-v4.md)'dir.

## Projeyle birlikte gelenler

- [`.github/copilot-instructions.md`](../.github/copilot-instructions.md): V4,
  güven sınırları, Next.js 16 ve doğrulama kurallarını tüm workspace işleri
  için kısa biçimde uygular.
- [`.github/instructions/`](../.github/instructions/): Next.js 16, Supabase
  SQL/RLS ve test dosyalarına göre yüklenen dar kapsamlı talimatlar.
- [`.github/skills/`](../.github/skills/): `next16-app-router`,
  `v4-database-workflow`, `project-e2e` ve `deep-audit` iş akışları. **Bu dizin
  yalnız VS Code Copilot içindir; OpenHands buradaki skill'leri
  görmez.** OpenHands proje skill'lerini tek bir yerden yükler:
  `.agents/skills/` (resmî doküman: Skills → Skill Locations; `.github/skills/`
  orada listelenmez). Yordamsal bilgi `AGENTS.md` ve `docs/` altındaki
  runbook'lardadır. **Taşıma kararı (#475): bu dört iş
  akışı `.agents/skills/`'e taşınmaz** — bu yordamsal
  bilgi (RLS/`search_path`, RPC grant'leri, pgTAP bağımsızlığı, Next 16
  sunucu/istemci sınırı) `AGENTS.md` ve runbook'larda
  zaten taşınır; ikinci bir kopya sapma yüzeyi yaratırdı.
  Skill içerikleri ihtiyaç oldukça yüklenir; her sohbete topluca eklenmez.
- [`.agents/skills/playwright-cli/`](../.agents/skills/playwright-cli/SKILL.md):
  Playwright CLI agent skill'i; komut satırından keşif/debug için kullanılır.
  Gerçek kullanıcı oturumunda Kilo'nun ana tarayıcı aracı aşağıda tanımlanan
  resmî Playwright MCP + Browser Extension'dır.
- Playwright CLI browser kayıtları `.playwright-cli/`, E2E çıktıları ise
  `.playwright/` altında tutulur; her iki dizin de Git ve VS Code arama/
  Explorer görünümünden hariçtir.
- [`.github/agents/v4-reviewer.agent.md`](../.github/agents/v4-reviewer.agent.md):
  komut çalıştırmayan, salt-okunur V4 inceleyicisi.
- [`.mcp.json`](../.mcp.json): Context7 için mevcut hosta özel
  MCP tanımıdır; Kilo Code'un MCP kaynağı değildir.
- [`.kilo/kilo.jsonc`](../.kilo/kilo.jsonc): **Kilo Code'un bu depoya özel
  MCP yapılandırmasının tek kaynağıdır.** Bu dosya `.gitignore` nedeniyle
  geliştiricinin yerelinde kalır ve GitHub'da bulunması beklenmez. Resmî uzak
  Context7, GitHub, Supabase, Vercel, Cloudflare ve Windows'ta Bun ile
  başlatılan Playwright MCP'yi tanımlar. Playwright MCP `--extension` ile
  Chrome/Edge'deki gerçek kullanıcı sekmelerine, tüm `network,storage,testing,
  vision,pdf,devtools` yetenekleriyle bağlanır. Kilo'nun proje yapılandırması
  global MCP ayarlarından önceliklidir. Top-level `mcp.<server>` biçimini
  kullanın; başka istemcilerin `mcpServers` biçimine dönüştürmeyin. Dosyaya
  hiçbir token, API key veya başka sır koyulmaz.
- Uzak sağlayıcılar için endpoint tanımı kimlik doğrulamasının tamamlandığı
  anlamına gelmez. Kilo → Settings → Agent Behaviour → MCP Servers bölümünde
  GitHub, Supabase, Vercel ve Cloudflare OAuth akışlarını tamamlayın. Context7
  ve yerel Playwright MCP provider OAuth kullanmaz. Playwright MCP'nin mevcut
  Chrome/Edge oturumuna erişmesi için resmî Browser Extension'ı ilgili profile
  yükleyin ve bağlantıda yalnız gereken tab'ları onaylayın. Tüm sunucuların
  `Connected/ready` olduğunu ve beklenen araçların yüklendiğini doğrulayın.
  GitHub uzak MCP: `https://api.githubcopilot.com/mcp/x/all`; Supabase:
  `https://mcp.supabase.com/mcp` (URL'de `project_ref` yoktur); Context7:
  `https://mcp.context7.com/mcp`; Vercel: `https://mcp.vercel.com`;
  Cloudflare: `https://mcp.cloudflare.com/mcp`. Supabase'in account, database,
  docs, debugging, development, functions, storage, branching, feedback ve
  notebooks grupları etkinleştirilmiştir. Böylece OAuth ile yetkilendirilen
  Supabase organizasyonundaki erişilebilir projeler hesap araçlarıyla birlikte
  görünür. Branching grubu etkin olsa da Supabase branch işlemleri uygun ücretli
  plan gerektirebilir; MCP ayarı plan/billing koşullarını aşmaz. Bu bağlantı bir
  projeye sabitlenmez; bu deponun birincil hedefi olarak her işlemde doğrulanmış
  isbulKKTC ref'ini seçin.
  Cloudflare OAuth sırasında isbulKKTC zone'u için gerekli hesap/zone izinlerini
  verin; endpoint tanımı kendi başına zone erişimi sağlamaz.
- Kilo'nun resmi MCP kılavuzu: https://kilo.ai/docs/automate/mcp/using-in-kilo-code.
  Kütüphane API/config araştırmasında ajandan `use context7` isteyin.
- [`.vscode/extensions.json`](../.vscode/extensions.json): workspace için
  önerilen eklentilerin kaynağıdır. `bun run tools:vscode-extensions` listedeki
  eklentileri workspace'in `.tools/vscode-extensions/` dizinine kurar ve
  kurulumlarını doğrular; Tailwind, ESLint ve Playwright sürümleri sabittir,
  diğer öneriler Marketplace'in güncel sürümüyle kurulur. Eklentiler kullanıcı
  profiline yazılmaz. `bun run vscode:open`, VS Code'u workspace'e özel uzantı
  ve kullanıcı-data diziniyle açar. Kurulum sırasında bu VS Code penceresi
  açıksa, eklentilerin yüklenmesi için pencereyi kapatıp `bun run vscode:open`
  ile yeniden açın. Bu yalıtılmış profilde Copilot kullanmak
  için GitHub'da ayrıca oturum açın. Bu makinedeki VS Code, GitHub Copilot Chat
  işlevini yerleşik `GitHub.copilot-chat@0.69.0` olarak içerir; Marketplace'in
  eski `0.48.1` sürümüyle yerleşik eklentinin üzerine yazılmaz/geriletilmez.
  Uzantı kimlikleri resmi Marketplace'te kontrol edilmiştir. Ancak mevcut VS
  Code 1.141.0 extension-host günlüğü yerleşik Copilot Chat için `authIssuers`
  API uyumsuzluğu kaydetti; bu uygulama/eklenti uyumsuzluğu workspace
  ayarlarından düzeltilemez. VS Code uygulama dosyaları ve kullanıcı profili
  değiştirilmedi; bu nedenle bu host'ta Copilot Chat işlevi doğrulanmış değildir.
  Resmi stable güncelleme kaynağı da aynı 1.141.0 sürüm ve commit'i gösterdiği
  için projeye aynı derlemenin bir kopyası kurulmadı. Marketplace sorgusu
  `0.48.1` sürümünü döndürdü; `0.69.0` yerleşik paketten eski olduğundan
  downgrade yapılmadı.
- Bu makinede Git çalıştırılabilir dosyası PATH'te bulunmadı. Proje dizini de
  Git deposu olarak başlatılmamış. `bun run tools:git`, resmî MinGit arşivini
  sabit `2.56.0.windows.2` sürümü ve SHA-256 doğrulamasıyla `.tools/git/` altına
  kurar; bu sistem PATH'ini veya Git deposu durumunu değiştirmez. Workspace
  `git.path` ayarı bu doğrulanmış ikiliyi seçer; `bun run vscode:open` ayrıca
  PATH'i yalnız açtığı proje kapsamlı VS Code sürecine ekler. Workspace
  terminalleri de Git'e PATH üzerinden erişir. Depo ayrıca açıkça
  başlatılmadıkça Git kaynak denetimi için depo oluşturulmaz.
- `supabase` CLI ve `@playwright/cli`, tam sürümle D: üzerindeki `devDependencies`
  olarak kilitlenir. `bun run test:db`, gerçek yerel Supabase/pgTAP testidir.
  Windows'ta Bun DB komutları Ubuntu 24.04 WSL2 içindeki Docker Engine/Compose
  ve `.tools/supabase-wsl/` altındaki aynı sürüm Linux CLI'yı kullanır.
- `bun run security:audit`, runtime bağımlılıklarını CI'da tarar. Denetim
  sırasında production audit temizdi; tam bağımlılık denetimi çıktısındaki yüksek
  uyarılar yalnız build/asset geliştirme bağımlılık zincirlerindedir. Paket
  registry bu zincirlerin yamalı sürümlerini henüz sunmadığından bunları major
  downgrade veya güvenli olmayan override ile geçiştirmeyin.
- Next.js 16.4'ün kurulu ESLint rehberi ESLint 9 ve 10'u destekler; ESLint 10
  kullanılır. Rehberin de belirttiği gibi, Next config içindeki bazı eklentiler
  peer aralığını henüz 10'a genişletmediğinden bağımlılık kurulumunda peer uyarısı
  görülebilir. `bun pm ls`, lint ve CI kurulum/test kapıları ayrıca doğrulanmalıdır.

## MCP erişim ve yetki modeli

MCP sunucularının tamamı `.kilo/kilo.jsonc` içinde etkin olarak tanımlıdır.
Sağlayıcı OAuth'u her Kilo kurulumunda kullanıcı tarafından tamamlanmalıdır;
bu dosya oturum açmaz, token üretmez ve hesabın sahip olmadığı yetkiyi vermez.
Bağlantı kurulmadan önce Kilo MCP ekranındaki sunucu durumunu doğrulayın.

| Sağlayıcı | Scope / hedef | MCP yetenekleri |
|---|---|---|
| GitHub | OAuth kimliğinin erişebildiği tüm repo/organizasyonlar; birincil depo `cenkmenk71-max/isbulkktc` | Tüm kullanılabilir toolset'ler: code, branch, issue, PR, Actions/CI, governance ve diğer erişilebilir GitHub kaynakları |
| Supabase | OAuth ile yetkilendirilen organizasyon(lar); birincil hedef `isbulkktc` (`uwmhquvzbilbfzdrlxmb`) | Account, database, docs, debugging, development, functions, storage, branching (plan uygunluğu gerekir), feedback, notebooks; yetkili tüm projeler |
| Vercel | OAuth kimliğinin erişebildiği tüm takımlar/projeler; birincil proje `isbulkktc` | Deployment, log, domain, environment metadata ve izin verilen proje/takım yönetimi |
| Cloudflare | OAuth sırasında yetki verilen hesaplar ve zone'lar; birincil zone `isbulkktc.com` | DNS, WAF, cache, TLS, Workers, R2, Turnstile, analytics ve izin verilen diğer API alanları |
| Playwright | Resmî Playwright MCP `--extension` + Chrome/Edge Browser Extension | Kullanıcının onayladığı gerçek sekmelerde oturumlu mouse/pointer, hover, drag/drop, screenshot, network ve DevTools denetimi |

- Supabase URL'sinde `project_ref` bilinçli olarak yoktur; hesap yönetimi ve
  aynı OAuth organizasyonunda erişilebilir tüm projeler açılır. Bu geniş erişim
  bilinçli kullanıcı talebidir. Her işlemde isbulKKTC ref'ini veya kullanıcının
  açıkça istediği diğer proje ref'ini doğrulayın; sırf benzer isim taşıdığı için
  başka bir projeyi asla seçmeyin.
- Vercel/Cloudflare araçlarının kapsamı OAuth hesabının ve seçilen izinlerin
  kapsamıdır. Her üretim işleminde hedef takım/proje/zone'u yeniden doğrulayın.
- MCP araçları read ve write kabiliyetlerine sahip olabilir. Erişimin tam olması
  koruma katmanlarını atlatmak veya her istekte otomatik canlı değişiklik
  yapmak anlamına gelmez. Üretim DB, deployment, DNS, WAF, secret ve domain
  değişiklikleri için işlem bazlı açık kullanıcı yetkisi ve geri dönüş planı
  gerekir.
- Kişisel erişim token'ı, service-role key, Cloudflare API token, Vercel token,
  OAuth refresh/access token veya uygulama sırları bu dosyalara/commite yazılmaz.
  Kilo'nun OAuth saklama alanı veya kullanıcının güvenli secret yönetimi
  kullanılmalıdır.
- Genel dosya sistemi MCP'si veya ikinci bir Supabase/GitHub/Vercel/Cloudflare
  wrapper'ı eklenmemiştir; mevcut resmî sunucular görev kapsamını karşılar.

## İlk doğrulama

```powershell
bun run lint
bun run typecheck
bun run test:unit
bun run security:audit
bun run tools:vscode-extensions
bun run vscode:open
bun run test:e2e
bun run build
```

Yerel Supabase CLI:

```powershell
bun run db:start
bun run db:status
bun run test:db
bun run db:stop
```

Geliştirme sunucusu, tarayıcı ve Bun önbelleği [VS Code workspace
ayarlarında](../.vscode/settings.json) D: sürücüsüne yönlendirilir. Windows'ta
terminal değişikliklerinin etkinleşmesi için VS Code'da yeni bir terminal açın.

### Windows yerel DB ve dış terminal

Supabase'in gerçek yerel Auth/PostgreSQL/Storage/pgTAP testi Docker Engine
gerektirir. Bu Windows makinesinde Docker Desktop yerine Ubuntu 24.04 WSL2
içinde çalışan Docker Engine ve Compose kullanılır; Windows Docker Desktop
veya makine geneli PATH/eklenti kurulumu gerekmez. Önce şu komutlarla daemon'ı
doğrulayın ve proje kapsamlı, sabit sürümlü Linux CLI'yı kurun:

```powershell
wsl -d Ubuntu-24.04 -- docker info --format '{{.ServerVersion}}'
wsl -d Ubuntu-24.04 -- docker compose version --short
bun run tools:supabase-wsl
bun run db:start
bun run test:db
bun run db:stop
```

`tools:supabase-wsl` CLI arşivini Supabase'in resmi GitHub release'inden alır,
sabit SHA-256 (`7074584113aa00495beeac661c41fb09f1ddd0a483cd7333894b0d080086dc6e`)
ile doğrular ve yalnız `.tools/supabase-wsl/` altına kurar. Windows'taki
`db:start`, `db:status`, `test:db`, `db:stop` komutları aynı WSL Ubuntu'ya ve
`/mnt/d/isbulkktc` yoluna yönlendirilir. `ISBULKKTC_WSL_DISTRO` farklı Ubuntu
dağıtım adı kullanılması gerektiğinde seçilebilir; seçilen dağıtımda Docker
Engine, Compose ve kullanıcı Docker erişimi önceden çalışıyor olmalıdır.
İlk çalıştırma Supabase container image'larını indirebilir. Bu nedenle disk ve
container kullanımı yeni Docker Desktop kurulumunun aksine mevcut WSL motoruna
aittir. `.github/workflows/ci.yml` de CLI sürümünü kilitleyip aynı Bun DB
komutlarını Ubuntu runner'da kullanır.

Bu bölüm ilk kurulum denetiminin tarihsel kaydıdır; güncel bir sağlık
garantisi veya değişmeyen test sayısı değildir. O denetimde Windows Supabase
CLI doğrudan çalışmadı (Windows tarafında Docker CLI yoktu ve 54322 kapalıydı).
Ubuntu 24.04 WSL2 içinde Docker Engine 29.8.1 ve Compose 5.5.1 görüldü; proje
içindeki sabit sürümlü WSL CLI kurulduktan sonra `bun run db:status` başarılı
oldu ve o tarihteki `bun run test:db` çalışması gerçek Supabase pgTAP üzerinde
1 SQL dosyası / 20 test ile `Result: PASS` verdi. Migration ve test kapsamı
zamanla değişebilir; güncel sonucu her zaman yeniden çalıştırarak alın.

VS Code workspace ayarı `PLAYWRIGHT_BROWSERS_PATH` değişkenini proje
`D:\isbulkktc\.tools\playwright-browsers` deposuna ayarlar. Dış PowerShell
terminalinde Playwright testlerini çalıştırırken de aynı değişkeni verin:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.tools\playwright-browsers"
bun run test:e2e
```

Değişken ayarlanmadan çalıştırılan Playwright, varsayılan olarak kullanıcı
profilindeki browser deposuna bakar; bu workspace kurulumu o konuma browser
kurmaz.

### Playwright yerel ve CI çalışma kipleri

Yerel `bun run test:e2e`, `playwright.config.ts` içindeki varsayılan
`webServer` komutuyla `bun run dev` başlatır ve `.next-playwright` çıktı
dizinini kullanır. Bu hızlı geliştirme kipidir; tek başına standalone üretim
sunucusunu test ettiği anlamına gelmez.

GitHub Actions CI farklı ve daha kapsamlı bir kip kullanır: önce seed verili
yerel Supabase stack'ini başlatır, sonra production standalone build üretir ve
Playwright shard'larını `node .next/standalone/server.js` sunucusuna karşı
çalıştırır. CI ayrıca DB/pgTAP işini ayrı bir job'da yürütür. Yerel bir
çalıştırmanın CI ile eşdeğer olduğunu söylemeden önce aynı Supabase, build,
environment ve server koşullarını gerçekten kurup doğrulayın.


### Lighthouse CI — production build performans ve SEO baseline

- `bun run build` ardından `bun run test:lighthouse` çalıştırılır. Araç
  `@lhci/cli@0.16.1` olarak exact version pinlidir.
- Lighthouse CI production server'ı kendi başlatır/kapatır; üç public route'u
  mobil profilde üç kez ölçer ve median sonuçları değerlendirir.
- HTML/JSON raporları `.lighthouseci/` altında oluşturulur. CI bunları public
  storage'a göndermeden, 7 gün saklanan private GitHub Actions artifact olarak
  yükler.
- İlk baseline incelenmeden eşikleri CI hatasına dönüştürme. Başlangıç kategori
  eşikleri warning seviyesindedir; mobil lab skorları CrUX/field Core Web Vitals
  yerine geçmez.
- Chrome yolu CI'da Playwright'ın kurduğu browser konumundan çözülür; local
  kullanımda geçerli bir Chrome kurulumu gerekir.

### Kilo talimatlarının ve becerilerinin gerçekten yüklenmesi

- Kök dosya adı tam olarak `AGENTS.md` olmalıdır. Kilo Code Settings içinde
  **Use Agent Rules** açık olmalıdır; talimat değişikliklerinden sonra yeni task
  veya yeni oturum başlatın.
- Kilo, `.agents/skills/` uyumluluk dizinini destekler. `KILO_DISABLE_EXTERNAL_SKILLS=true`
  ayarı bu becerileri kapatır; ortamı doğrulayın. Beceri değişikliklerinde
  `/reload` veya yeni oturum kullanın.
- Kilo'nun `instructions` config anahtarı ve agent-specific prompt'ları
  `AGENTS.md`'den daha yüksek önceliklidir. Global/project talimatlarında
  `AGENTS.md` kurallarını geçersiz kılan eski bir prompt olmadığını kontrol edin.
- Tam kapsamlı site QA, görsel/fonksiyonel audit ve regression remediation için
  `.agents/skills/isbulkktc-quality-engineering/SKILL.md` becerisini çağırın.
  `playwright-cli` becerisi yalnızca alt seviye CLI komut referansıdır; kalite
  kapsamının veya kanıt raporunun yerine geçmez.

### Kilo Code Playwright MCP: gerçek kullanıcı tarayıcısı ve tüm etkileşim yetenekleri

Bu projede Kilo ajanının kullanıcının onayladığı gerçek Chrome/Edge sekmesinde
arayüzü denetleyebilmesi için Playwright'ın resmî MCP sunucusu, resmî Browser
Extension üzerinden çalıştırılır. Extension seçilen profilin oturumunu ve
kurulu browser extension'larını kullanabilir. Vision mouse araçları, Playwright
tarafından tarayıcı içine gönderilen koordinat tabanlı mouse/pointer olaylarıdır:
CSS hover, pointer handler, tıklama, drag/drop ve canvas etkileşimini test eder;
fiziksel işletim sistemi faresini hareket ettirmez ve donanım/touch/native OS
diyalog testi anlamına gelmez.
Resmî rehberler:
- https://playwright.dev/mcp/configuration/browser-extension
- https://playwright.dev/mcp/capabilities
- https://playwright.dev/mcp/vision-mode

Aşağıdaki kayıt, mevcut .kilo/kilo.jsonc dosyasının top-level mcp nesnesine
eklenmelidir. Var olan GitHub, Supabase, Vercel, Cloudflare ve Context7
kayıtlarını koruyun:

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

- @playwright/mcp sürümü 0.0.86 olarak sabitlenir; unpinned latest kullanılmaz.
- Resmî Browser Extension'ı agent'ın kontrol edeceği Chrome/Edge profiline kurun.
  İlk bağlantıda yalnız görev için gereken sekmeleri seçip onaylayın.
- MCP server Connected/ready olduktan sonra core browser araçlarıyla birlikte
  browser_mouse_move_xy, browser_mouse_click_xy, browser_mouse_drag_xy,
  browser_mouse_down, browser_mouse_up ve browser_mouse_wheel araçlarının
  geldiğini doğrulayın.
- vision gerçek koordinatlı fare/imleç hareketi içindir. network request
  interception ve network-state senaryoları; testing browser assertion ve
  locator üretimi; devtools trace/video/action recording; pdf PDF çıktısı;
  storage cookie/localStorage/sessionStorage yönetimi sağlar. Tam kapasite
  için altı capability bilerek etkinleştirilmiştir.
- storage araçları kullanıcının gerçek session'ını incelemek, dışa aktarmak
  veya değiştirmek için kullanılamaz. Cookie, bearer token, auth state veya
  local/session storage değerleri okunmaz, yazdırılmaz, kaydedilmez ya da
  rapora/loga/repoya yazılmaz. Storage mutasyonu yalnız sentetik ve izole test
  oturumlarında yapılır. Screenshot, snapshot, trace, kayıt ve network payload
  kişisel veri içerebilir; kalıcı artefact veya PR eki yapmadan önce maskele ya
  da at. Aynı profil/tab için MCP ve CLI'ı eşzamanlı kontrolcü olarak çalıştırma.
- Gerçek mouse/pointer ve hover animasyonu incelemesi için browser görünür
  çalışmalıdır. Kullanıcı istemedikçe --background eklenmez.
- Extension gerçek kullanıcı oturumuna erişebildiği için yalnız onaylanmış
  sekmeler kontrol edilir. İlgisiz/kişisel tab'lar incelenmez.
- Playwright MCP manuel keşif ve oturumlu browser içindir; mevcut
  @playwright/test ve bun run test:e2e sentetik verili regresyon için korunur.
  Pixel regression ve axe testleri de kendi kalite kapıları olarak kalır.

### Bütünleşik kalite-denetim sistemi

docs/quality-engineering.md, Kilo ajanının kullanacağı katmanlı test matrisini,
fare/klavye akışlarını, rol bazlı testleri, Supabase incelemesini, bulgu
formatını ve düzeltme/doğrulama çevrimini tanımlar. Geniş denetim veya hata
düzeltme görevlerinde bu belge okunmalıdır.

Mevcut katmanlar: Playwright MCP gerçek tarayıcı/pointer; Playwright Test E2E;
Sharp pixel diff; axe-core; node:test unit/security/integration; Supabase pgTAP
ve MCP; GitHub Actions; Vercel/Cloudflare deployment/runtime kanıtı.

Lighthouse CI package/CI içinde henüz doğrulanmamıştır; performans/SEO
otomasyonu için anlamlı bir sonraki eksiktir. Eklenirse sürümü sabitlenmeli,
production build üzerinde sentetik veriyle çalışmalı, raporlar private CI
artifact olarak saklanmalı ve lab skorları field Core Web Vitals ile
karıştırılmamalıdır. Sentry bağlantısı da doğrulanmamıştır; Vercel runtime
logs'un karşılamadığı üretim hata izleme ihtiyacı kanıtlanırsa ayrıca
değerlendirilmelidir.
