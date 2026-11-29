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
  Playwright'ın resmi CLI agent skill'i; browser araçlarını context-efficient
  biçimde kullanır ve `@playwright/cli` ile aynı sürümde tutulur.
- Playwright CLI browser kayıtları `.playwright-cli/`, E2E çıktıları ise
  `.playwright/` altında tutulur; her iki dizin de Git ve VS Code arama/
  Explorer görünümünden hariçtir.
- [`.github/agents/v4-reviewer.agent.md`](../.github/agents/v4-reviewer.agent.md):
  komut çalıştırmayan, salt-okunur V4 inceleyicisi.
- [`.mcp.json`](../.mcp.json): Context7 için mevcut hosta özel
  MCP tanımıdır; Kilo Code'un MCP kaynağı değildir.
- [`.kilo/kilo.jsonc`](../.kilo/kilo.jsonc): **Kilo Code'un bu depoya özel
  MCP yapılandırmasının tek kaynağıdır.** Uzak Context7, Windows üzerinde
  `cmd /c bunx @playwright/mcp@0.0.86` ile başlatılan yerel Playwright ve resmî uzak GitHub, Supabase,
  Vercel ve Cloudflare sunucularını tanımlar. Kilo'nun proje yapılandırması global Kilo MCP
  ayarlarından önceliklidir. Kayıtlar Kilo'nun belgelenen düz
  `mcp.<sunucu>` biçimindedir; farklı istemcilerin `mcp.servers` şemasına
  körlemesine dönüştürülmez. JSONC dosyasına token, API key veya başka sır
  koyulmaz.
- Uzak sağlayıcılar için dosyada endpoint'in bulunması, kimlik doğrulamasının
  tamamlandığı anlamına gelmez. İlk kullanımda Kilo → Settings → Agent
  Behaviour → MCP Servers bölümünde uzak GitHub, Supabase, Vercel ve Cloudflare
  sunucularının desteklediği OAuth akışını tamamlayın. Context7 uzak endpoint'i
  için OAuth beklenmez; yerel Playwright `cmd /c bunx @playwright/mcp@0.0.86` ile başlatılır ve OAuth
  kullanmaz. Tüm sunucuların `Connected/ready` durumunu ve gereken araçların
  listelendiğini doğrulayın.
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
