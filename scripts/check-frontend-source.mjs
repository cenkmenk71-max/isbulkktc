import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const exists = async (path) =>
  access(new URL(`../${path}`, import.meta.url), constants.F_OK);

// Homepage hero and sector photos are served as WebP at quality 90.
//
// Measured against quality 100 on the six originals at their largest served
// width (1920px): PSNR 42.6-45.6 dB and SSIM 0.987-0.997, i.e. at or above the
// ~40 dB / 0.98 "visually indistinguishable" bar, for ~43% fewer bytes (the
// served homepage drops from 5.50 MB to ~3.1 MB at DPR 1).
//
// AVIF is not the answer in this Next version (16.4.2). It scales the AVIF
// quality by 50/80 (`node_modules/next/dist/server/image-optimizer/transform.js`)
// and encodes at effort 3, so `quality={100}` maps to AVIF 63 and scores far
// worse than WebP 100 (Girne: PSNR 35.9 / SSIM 0.964 vs 50.9 / 0.997). Even at
// effort 6 AVIF only matches WebP 90 for the same bytes while taking ~33s per
// image instead of ~0.6s, so `formats: ["image/webp"]` stays.
const homepageImageQuality = 90;

const css = await read("src/styles/global.css");
const home = await read("src/components/home/home-experience.tsx");
const homeJourneys = await read("src/components/home/home-journeys.tsx");
const sectorCard = await read("src/components/home/sector-card.tsx");
const sectorExplorer = await read("src/components/home/sector-explorer.tsx");
const signatureBanner = await read("src/components/home/signature-banner.tsx");
const header = await read("src/components/layout/site-header.tsx");
const logo = await read("src/components/brand/logo.tsx");
const footer = await read("src/components/layout/site-footer.tsx");
const freelance = await read(
  "src/components/freelance/freelance-experience.tsx",
);
const jobsExperience = await read(
  "src/components/jobs/jobs-experience.tsx",
);
const companyDirectoryPage = await read(
  "src/app/[locale]/(public)/companies/page.tsx",
);
const editorialPages = await read("src/features/editorial/brand-pages.tsx");
const accountSceneMedia = await read(
  "src/components/layout/account-scene-media.tsx",
);
const localeLayout = await read("src/app/[locale]/layout.tsx");
const packagesPage = await read(
  "src/components/packages/packages-experience.tsx",
);
const packagesShowcase = await read(
  "src/components/packages/packages-interactive-showcase.tsx",
);
const packagesPanel = await read(
  "src/experience/scenes/vend-pricing/components/Panel.tsx",
);
const packageInquiry = await read("src/components/packages/package-inquiry.ts");
const packagePricing = await read("src/components/packages/package-pricing.ts");
const packageInquiryActions = await read("src/components/packages/package-inquiry-actions.tsx");
const packagesScene = await read(
  "src/experience/scenes/vend-pricing/components/Scene.tsx",
);
const packagesMachine = await read(
  "src/experience/scenes/vend-pricing/vend-machine.tsx",
);
const packagesMachineControls = await read(
  "src/experience/scenes/vend-pricing/components/Machine.tsx",
);
const packagesLabels = await read(
  "src/experience/scenes/vend-pricing/lib/labels.ts",
);
const packagesPlans = await read(
  "src/experience/scenes/vend-pricing/lib/plans.ts",
);
const packagesLive = await read(
  "src/experience/scenes/vend-pricing/lib/live.ts",
);
const dashboard = await read(
  "src/app/[locale]/(candidate)/profile/dashboard/page.tsx",
);
const profileForm = await read(
  "src/features/candidates/candidate-profile-form.tsx",
);
const profileAction = await read("src/features/candidates/actions.ts");
const profileSchema = await read("src/features/candidates/schemas.ts");
const userDal = await read("src/server/dal/user.ts");
const candidateProfileBaseMigration = await read(
  "supabase/migrations/20261013000000_v4_identity_companies_security.sql",
);
const candidateProfileSectionsMigration = await read(
  "supabase/migrations/20261014000000_v4_candidate_profile_sections.sql",
);
const nextConfig = await read("next.config.ts");
const trMessages = JSON.parse(await read("src/messages/tr.json"));
const enMessages = JSON.parse(await read("src/messages/en.json"));
const consentModel = await read("src/components/analytics/consent.ts");
const consentBrowser = await read("src/components/analytics/consent-browser.ts");
const cookieConsent = await read("src/components/analytics/cookie-consent.tsx");
const googleAnalytics = await read("src/components/analytics/google-analytics.tsx");

const expectedTokens = new Map([
  ["--color-vanadium-50", "#f0f1ed"],
  ["--color-vanadium-100", "#e4e7e2"],
  ["--color-vanadium-200", "#d1d5d0"],
  ["--color-vanadium-300", "#b5bcb7"],
  ["--color-vanadium-400", "#929a96"],
  ["--color-vanadium-500", "#707875"],
  ["--color-vanadium-600", "#555d5a"],
  ["--color-vanadium-700", "#414846"],
  ["--color-vanadium-800", "#303735"],
  ["--color-vanadium-850", "#292f2d"],
  ["--color-vanadium-900", "#222827"],
  ["--color-vanadium-950", "#171b1a"],
  ["--color-crayon-50", "#f5f2eb"],
  ["--color-crayon-100", "#ece7de"],
  ["--color-crayon-200", "#e1dbd0"],
  ["--color-crayon-300", "#d2cbbf"],
  ["--color-crayon-400", "#bdb5a8"],
  ["--color-crayon-500", "#a59d90"],
  ["--color-crayon-600", "#8a8378"],
  ["--color-crayon-700", "#716a60"],
  ["--color-crayon-800", "#5a554d"],
  ["--color-crayon-950", "#38352f"],
  ["--color-crayon-surface", "#faf8f3"],
  ["--color-crayon-highlight", "#fffdf8"],
  ["--color-shade-green-50", "#f1f6f2"],
  ["--color-shade-green-100", "#e2ece5"],
  ["--color-shade-green-200", "#c6d8cb"],
  ["--color-shade-green-300", "#9cbba7"],
  ["--color-shade-green-400", "#709b82"],
  ["--color-shade-green-500", "#4b8066"],
  ["--color-shade-green-600", "#326c54"],
  ["--color-shade-green-700", "#245845"],
  ["--color-shade-green-800", "#194435"],
  ["--color-shade-green-900", "#123128"],
  ["--color-shade-green-950", "#0d211b"],
  ["--color-status-success", "#236746"],
  ["--color-status-success-bg", "#e8f4ec"],
  ["--color-status-warning", "#85520a"],
  ["--color-status-warning-bg", "#fff3d9"],
  ["--color-status-error", "#b42318"],
  ["--color-status-error-bg", "#fdebe9"],
]);

for (const [token, color] of expectedTokens) {
  const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(
    css,
    new RegExp(`${escapedToken}\\s*:\\s*${color}\\b`, "i"),
    `Missing or changed design token ${token}`,
  );
}

const assets = [
  "assets-src/page-heroes/about.png",
  "assets-src/page-heroes/blog.png",
  "assets-src/page-heroes/companies.png",
  "assets-src/page-heroes/contact.png",
  "assets-src/page-heroes/freelance.png",
  "assets-src/page-heroes/jobs.png",
  "assets-src/page-heroes/packages.png",
  "public/images/Girne.webp",
  "public/images/og-cover.webp",
  "public/images/Gazimağusa.webp",
  "public/images/güzelyurt.jpg",
  "public/images/iskele.jpg",
  "public/images/lefkoşa.jpeg",
  "public/images/lefke.jpg",
  "public/images/about-hero.webp",
  "public/images/contact-hero.webp",
  "public/images/companies-hero.webp",
  "public/images/blog-hero.webp",
  "public/images/jobs-hero.webp",
  "public/images/freelance-hero.webp",
  "public/images/packages-hero.webp",
  "src/assets/fonts/manrope-variable.ttf",
  "src/assets/fonts/OFL.txt",
  "src/assets/fonts/ADDITIONAL-FONTS-OFL.txt",
  "public/images/homepage-metal-feature-strip.png",
  "public/images/isbul-logo-mark-black.png",
  "public/images/isbul-logo-mark-white.png",
];
for (const asset of assets) await exists(asset);

const sectorPhotos = [
  ["technology", "technology", "pexels-zayed-hossain-52728970-36706460.jpg"],
  ["education", "education", "pexels-max-fischer-5212338.jpg"],
  ["health", "health", "pexels-shvetsa-6291246.jpg"],
  ["tourism", "tourism", "pexels-imda-12160204.jpg"],
  ["architecture", "architecture", "pexels-a-darmel-7641896.jpg"],
  [
    "construction",
    "construction",
    "pexels-anthonyshkraba-production-8278912.jpg",
  ],
  [
    "businessServices",
    "business-services",
    "pexels-august-de-richelieu-4427422.jpg",
  ],
  ["gastronomy", "gastronomy", "pexels-emris-17086288.jpg"],
  [
    "manufacturing",
    "manufacturing",
    "pexels-frans-van-heerden-201846-13974251.jpg",
  ],
  ["creativeMedia", "creative-media", "pexels-jonathanborba-13451104.jpg"],
  ["remoteWork", "remote-work", "pexels-mikhail-nilov-8297074.jpg"],
  [
    "renewableEnergy",
    "renewable-energy",
    "pexels-nc-farm-bureau-mark-15751132.jpg",
  ],
  ["agriculture", "agriculture", "pexels-nc-farm-bureau-mark-28513536.jpg"],
  ["foodProduction", "food-production", "pexels-silverkblack-36697940.jpg"],
  [
    "hospitality",
    "hospitality",
    "pexels-quang-nguyen-vinh-222549-14036250.jpg",
  ],
  ["logistics", "logistics", "pexels-shuaizhi-tian-485596-20715652.jpg"],
];
for (const [key, image, original] of sectorPhotos) {
  await exists(`assets-src/sector-photos/${original}`);
  await assert.rejects(
    exists(`public/images/sector-${image}.webp`),
    `Do not keep a duplicate public WebP for the original ${original}.`,
  );
  assert.match(
    home,
    new RegExp(
      `import ${image.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}Photo from "\\.\\.\\/\\.\\.\\/\\.\\.\\/assets-src\\/sector-photos\\/${original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`,
    ),
  );
  assert.ok(
    trMessages.HomePage.sectors[key],
    `Missing Turkish copy for ${key}.`,
  );
  assert.ok(
    enMessages.HomePage.sectors[key],
    `Missing English copy for ${key}.`,
  );
}
assert.equal(sectorPhotos.length, 16);
assert.equal(
  Object.keys(trMessages.HomePage.sectors).length,
  sectorPhotos.length,
);
assert.match(home, /image: StaticImageData/);
assert.match(sectorCard, /data-sector-image=\{sector\.image\.src\}/);
assert.match(sectorCard, /sizes="\(max-width: 1100px\) 50vw, 25vw"/);
assert.match(
  sectorCard,
  new RegExp(`quality=\\{${homepageImageQuality}\\}`),
);
assert.doesNotMatch(sectorCard, /unoptimized/);
assert.match(nextConfig, /formats:\s*\["image\/webp"\]/);

const homeHeroSources = [
  ["girnePhoto", "Girne.webp"],
  ["gazimagusaPhoto", "Gazimağusa.webp"],
  ["guzelyurtPhoto", "güzelyurt.jpg"],
  ["iskelePhoto", "iskele.jpg"],
  ["lefkosaPhoto", "lefkoşa.jpeg"],
  ["lefkePhoto", "lefke.jpg"],
];
for (const [importName, asset] of homeHeroSources) {
  assert.match(
    home,
    new RegExp(
      `import ${importName} from "\\.\\.\\/\\.\\.\\/\\.\\.\\/public\\/images\\/${asset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`,
    ),
  );
  assert.match(
    home,
    new RegExp(
      `asset: "/images/${asset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`,
    ),
  );
}
assert.doesNotMatch(
  home,
  /assets-src\/.*(?:Girne|kyrenia|gazimagusa|guzelyurt|iskele|lefkoşa|lefke)/i,
);

assert.match(
  home,
  /const homeHeroSlides = \[[\s\S]*district: "girne", asset: "\/images\/Girne\.webp", src: girnePhoto/,
);
assert.match(home, /data-home-hero-photo=\{slide\.district\}/);
assert.match(home, /data-home-hero-source=\{slide\.asset\}/);
assert.match(home, /className="home-hero-rays"/);
assert.doesNotMatch(home, /hero-description|copy\("subtitle"\)/);
assert.match(
  home,
  /district: "guzelyurt", asset: "\/images\/güzelyurt\.jpg", src: guzelyurtPhoto/,
);
assert.match(
  home,
  /district: "iskele", asset: "\/images\/iskele\.jpg", src: iskelePhoto/,
);
assert.doesNotMatch(home, /commons\.wikimedia\.org|creativecommons\.org/);
assert.match(freelance, /src="\/images\/freelance-hero\.webp"/);
assert.doesNotMatch(freelance, /assets-src\/freelance-photos/);
assert.match(
  localeLayout,
  /import \{ IBM_Plex_Sans_Arabic, Literata \} from "next\/font\/google"/,
);
assert.match(
  localeLayout,
  /subsets: \["latin", "latin-ext", "cyrillic", "cyrillic-ext", "greek", "greek-ext"\]/,
);
assert.match(localeLayout, /subsets: \["arabic", "latin", "latin-ext"\]/);
assert.match(css, /--font-display:\s*var\(--font-literata\)/);
assert.match(
  css,
  /html\[lang="fa"\]\s*\{[^}]*--font-display:\s*var\(--font-plex-arabic\)/,
);
assert.match(css, /font-family:\s*var\(--font-display\)/);
assert.doesNotMatch(css, /-webkit-font-smoothing:\s*antialiased/);
assert.match(
  home,
  /loading=\{slide\.district === "girne" \? "eager" : "lazy"\}/,
);
assert.match(home, /sizes="100vw"/);
assert.match(home, new RegExp(`quality=\\{${homepageImageQuality}\\}`));
assert.match(home, /hero-light-layer--readability/);
assert.match(home, /hero-light-layer--warmth/);
assert.match(home, /hero-light-layer--vignette/);
assert.match(css, /@keyframes home-hero-photo-cycle/);
assert.match(
  css,
  /@keyframes hero-copy-enter/,
  "the hero copy intro must be a CSS animation so it plays before JavaScript loads",
);
assert.match(
  css,
  /animation:\s*hero-copy-enter[^;]*backwards/,
  "the hero intro must use `backwards` fill so each line is hidden during its delay",
);
assert.match(css, /@keyframes home-hero-rays-drift/);
assert.match(home, /<SignatureBanner\s*\/>/);
assert.match(home, /className="sector-showcase"/);
assert.match(
  sectorCard,
  new RegExp(`<Image\\s+src={sector\\.image}[\\s\\S]*?quality=\\{${homepageImageQuality}\\}`),
);
assert.doesNotMatch(sectorCard, /unoptimized/);
assert.match(home, /<SectorDirectory/);
assert.match(home, /featuredSectors\.map/);
assert.match(home, /allSectorData\s*=\s*sectors\.map/);
assert.match(home, /<SectorExplorer/);
assert.match(sectorExplorer, /type="search"/);
assert.match(sectorExplorer, /aria-pressed={selectedCategory/);
assert.match(sectorExplorer, /sector-explorer-empty/);
assert.match(homeJourneys, /href="\/register"/);
assert.match(
  homeJourneys,
  /pathname: "\/register", query: \{ audience: "employer" \}/,
);
assert.doesNotMatch(home, /home-career-visual|career-search\.webp/);
assert.doesNotMatch(css, /\.home-start-panel|\.home-start-option/);

for (const asset of [
  "Girne.webp",
  "Gazimağusa.webp",
  "güzelyurt.jpg",
  "iskele.jpg",
  "lefkoşa.jpeg",
  "lefke.jpg",
]) {
  const photo = await readFile(
    new URL(`../public/images/${asset}`, import.meta.url),
  );
  if (/\.webp$/i.test(asset)) {
    assert.equal(photo.toString("ascii", 0, 4), "RIFF");
    assert.equal(photo.toString("ascii", 8, 12), "WEBP");
  } else {
    assert.deepEqual([...photo.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  }
  assert.ok(
    photo.length < 500_000,
    `Original district image ${asset} should remain below 500 KB.`,
  );
  assert.match(
    home,
    new RegExp(
      `asset: "/images/${asset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`,
    ),
  );
}
for (const [asset, component] of [
  ["companies-hero", companyDirectoryPage],
  ["about-hero", editorialPages],
  ["contact-hero", editorialPages],
  ["blog-hero", editorialPages],
  ["jobs-hero", jobsExperience],
  ["freelance-hero", freelance],
  ["packages-hero", packagesPage],
]) {
  const optimized = await readFile(
    new URL(`../public/images/${asset}.webp`, import.meta.url),
  );
  assert.equal(optimized.toString("ascii", 0, 4), "RIFF");
  assert.equal(optimized.toString("ascii", 8, 12), "WEBP");
  assert.ok(
    optimized.length < 500_000,
    `Hero photo ${asset} should remain below 500 KB.`,
  );
  assert.match(component, new RegExp(`/images/${asset}\\.webp`));
  assert.match(
    component,
    new RegExp(`src="/images/${asset}\\.webp"[\\s\\S]{0,220}?quality=\\{85\\}`),
    `Page hero ${asset} should request quality 85.`,
  );
}
assert.match(editorialPages, /className="editorial-hero-background-image\b/);
assert.match(css, /\.editorial-hero\s*\{[\s\S]*?minmax\(300px,\s*0\.9fr\)/);

// Account scene videos must be real footage, not 6 KB placeholder stubs, and
// must ship the modern codec ladder (AV1 primary + H.264 fallback) with a poster.
const sceneVideos = ["othello-kalesi", "st-hilarion-kalesi", "mavi-kosk"];
function isFastStart(buffer) {
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset);
    if (size < 8) break;
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    if (type === "moov") return true;
    if (type === "mdat") return false;
    offset += size;
  }
  return false;
}
for (const name of sceneVideos) {
  const av1 = await readFile(
    new URL(`../public/videos/account-gallery/${name}.av1.mp4`, import.meta.url),
  );
  const h264 = await readFile(
    new URL(`../public/videos/account-gallery/${name}.mp4`, import.meta.url),
  );
  const poster = await readFile(
    new URL(
      `../public/videos/account-gallery/${name}-poster.webp`,
      import.meta.url,
    ),
  );
  assert.ok(
    av1.length > 400_000 && h264.length > 400_000,
    `Account scene video ${name} looks like a placeholder stub (av1 ${av1.length}B, h264 ${h264.length}B).`,
  );
  assert.ok(
    av1.length < 12_000_000 && h264.length < 12_000_000,
    `Account scene video ${name} exceeds the 12 MB budget per file.`,
  );
  // AV1 exists to beat H.264 on bytes at equal-or-better quality. Two clips once
  // shipped AV1 *larger* than their H.264 fallback (up to 1.40x) because they
  // were encoded at a higher bitrate, so the modern codec was pure extra weight
  // for browsers that pick it. Keep AV1 strictly smaller.
  assert.ok(
    av1.length < h264.length,
    `Account scene video ${name}.av1.mp4 (${av1.length}B) must be smaller than its H.264 fallback (${h264.length}B); the AV1 encode is wasting bytes.`,
  );
  assert.equal(av1.toString("latin1", 4, 8), "ftyp");
  assert.equal(h264.toString("latin1", 4, 8), "ftyp");
  assert.ok(isFastStart(av1), `${name}.av1.mp4 must be faststart (moov first).`);
  assert.ok(isFastStart(h264), `${name}.mp4 must be faststart (moov first).`);
  assert.equal(poster.toString("ascii", 0, 4), "RIFF");
  assert.equal(poster.toString("ascii", 8, 12), "WEBP");
  assert.match(
    accountSceneMedia,
    new RegExp(`/videos/account-gallery/${name}\\.av1\\.mp4`),
  );
  assert.match(
    accountSceneMedia,
    new RegExp(`/videos/account-gallery/${name}-poster\\.webp`),
  );
}
assert.match(accountSceneMedia, /av01\.0\.04M\.08/);
assert.match(accountSceneMedia, /avc1\.640028/);
assert.match(accountSceneMedia, /sources\.map/);
assert.match(accountSceneMedia, /poster=\{videos\[activeVideoIndex\]\.poster\}/);

// The editorial scene panel is part of every EditorialFormPage caller's
// identity. `/company/new` once omitted the two scene props, so the dark column
// rendered with no photos or video at all — a gap no other check caught because
// the props were optional and no E2E spec covered that route. Require both props
// in the component signature and at every call site.
const editorialFormPage = await read(
  "src/components/layout/editorial-form-page.tsx",
);
assert.match(
  editorialFormPage,
  /sceneMediaLabel:\s*string;/,
  "EditorialFormPage must declare sceneMediaLabel as a required string prop.",
);
assert.match(
  editorialFormPage,
  /sceneVideoUnavailable:\s*string;/,
  "EditorialFormPage must declare sceneVideoUnavailable as a required string prop.",
);
assert.doesNotMatch(
  editorialFormPage,
  /sceneMediaLabel\?:/,
  "sceneMediaLabel must stay required so a caller cannot silently drop the scene media.",
);
// The props being required is not enough: the component could still receive them
// and never forward them, or gate the panel behind a condition (the original bug
// was `{sceneMediaLabel && sceneVideoUnavailable ? … : null}`). Assert the three
// invariants separately rather than one whitespace-exact regex, so adding an
// unrelated prop to `AccountSceneMedia` does not fail the gate for no reason.
assert.match(
  editorialFormPage,
  /<AccountSceneMedia/,
  "EditorialFormPage must render AccountSceneMedia so the scene panel mounts.",
);
assert.match(
  editorialFormPage,
  /label=\{sceneMediaLabel\}/,
  "EditorialFormPage must forward sceneMediaLabel to AccountSceneMedia.",
);
assert.match(
  editorialFormPage,
  /videoUnavailable=\{sceneVideoUnavailable\}/,
  "EditorialFormPage must forward sceneVideoUnavailable to AccountSceneMedia.",
);
assert.doesNotMatch(
  editorialFormPage,
  /sceneMediaLabel\s*&&/,
  "the scene panel must not be gated behind a truthiness check on its own props.",
);
const editorialFormCallers = [
  "src/app/[locale]/(auth)/login/page.tsx",
  "src/app/[locale]/(auth)/register/page.tsx",
  "src/app/[locale]/(auth)/forgot-password/page.tsx",
  "src/app/[locale]/(auth)/reset-password/page.tsx",
  "src/app/[locale]/(company)/company/new/page.tsx",
];
for (const caller of editorialFormCallers) {
  const source = await read(caller);
  assert.match(
    source,
    /sceneMediaLabel=\{/,
    `${caller} must pass sceneMediaLabel so the scene panel shows its photos and video.`,
  );
  assert.match(
    source,
    /sceneVideoUnavailable=\{/,
    `${caller} must pass sceneVideoUnavailable so the scene panel can report a broken clip.`,
  );
}
assert.match(css, /\.editorial-hero\s*\{[\s\S]*?minmax\(300px,\s*0\.9fr\)/);
assert.match(css, /\.home-page \.hero-photo-image \{\s*transform: none;/);
assert.doesNotMatch(css, /\.hero-scene-window|\.hero-scene-foliage/);
// Every district carries a measured focal point, and no breakpoint may clobber
// it with a blanket object-position (the old 740px rule did, which is what made
// the phone crop look arbitrary).
for (const district of [
  "girne",
  "gazimagusa",
  "guzelyurt",
  "iskele",
  "lefkosa",
  "lefke",
]) {
  assert.match(
    css,
    new RegExp(
      `\\.home-page \\.hero-photo-image\\[data-home-hero-photo="${district}"\\] \\{\\s*object-position: [0-9]+% [0-9]+%;`,
    ),
  );
}
assert.doesNotMatch(css, /object-position: 64% center/);
assert.doesNotMatch(css, /object-position: right bottom/);
assert.match(
  (
    await readFile(new URL("../scripts/measure-hero-crops.mjs", import.meta.url))
  ).toString(),
  /bestOffset/,
);
assert.match(signatureBanner, /homepage-metal-feature-strip\.png/);
assert.match(signatureBanner, /useTranslations\('FeatureStrip'\)/);
assert.match(
  signatureBanner,
  /loading="lazy"/,
  "the below-the-fold signature banner image must not compete with the hero for initial bandwidth",
);
assert.doesNotMatch(
  signatureBanner,
  /loading="eager"/,
  "the below-the-fold signature banner must not eagerly load",
);
assert.match(nextConfig, /qualities:\s*\[75,\s*85,\s*90,\s*95,\s*100\]/);
assert.match(packagesPage, /src="\/images\/packages-hero\.webp"/);
assert.doesNotMatch(packagesPage, /assets-src\/kyrenia-harbor/);
assert.match(packagesPage, /quality=\{85\}/);
assert.doesNotMatch(packagesPage, /unoptimized/);

for (const path of [home, header, footer, freelance]) {
  assert.doesNotMatch(
    path,
    /#(?:jobs|companies|packages|employers|how-it-works|product-notice)/,
  );
  assert.doesNotMatch(
    path,
    /demo-content|sampleListings|sampleCategories|applicationSubmitted/,
  );
}
assert.match(header, /href: '\/freelance'/);
assert.doesNotMatch(header, /navCopy\('home'\)|icon:\s*House/);
assert.match(header, /<Link href="\/#top" aria-label={navCopy\('homeLabel'\)}/);
assert.match(header, /href: '\/companies'/);
assert.match(header, /href: '\/packages'/);
assert.equal(trMessages.Nav.freelance, "Serbest çalışma");
assert.equal(trMessages.Nav.employer, "Şirketler");
assert.equal("home" in trMessages.Nav, false);
assert.equal(trMessages.Nav.packages, "Paketler");
assert.doesNotMatch(
  header,
  /is-planned|code: 'ru'|code: 'el'|code: 'fa'|code: 'de'|code: 'he'/,
);
assert.match(footer, /href="\/profile\/dashboard"/);
assert.match(freelance, /href="\/register"/);
assert.doesNotMatch(freelance, /category|search|filter|sample|demo/i);
assert.match(packagesPage, /href="#packages-current"/);
assert.match(packagesPage, /preload/);
assert.match(packagesPage, /const packageTiers = \[/);
assert.match(packagesPage, /const packageTerms = \{/);
assert.match(packagesPage, /<PackagesInteractiveShowcase/);
assert.doesNotMatch(
  packagesPage,
  /InteractivePackageCard|packages-card-visual/,
);
assert.match(packagesShowcase, /role="group"/);
assert.match(packagesPanel, /aria-pressed=/);
// The inquiry draft carries the selected package, locale-formatted duration,
// and displayed price to the user's chosen contact channel.
assert.match(
  packagesPanel,
  /const formattedDuration = new Intl\.NumberFormat\(locale,\s*\{\s*style: "unit",\s*unit: "day",\s*unitDisplay: "long",\s*\}\)\.format\(selectedDuration\)/,
);
assert.match(
  packagesPanel,
  /const messageBody = inquiryBody\s*\.replaceAll\("%PACKAGE%", plan\.name\)\s*\.replaceAll\("%COMPANY%", ""\)\s*\.replaceAll\("%REFERENCE%", "—"\)\s*\.replaceAll\("%DURATION%", formattedDuration\)\s*\.replaceAll\("%PRICE%", formattedPrice\)/,
);
// Paid package CTAs post the selected plan, duration and contact channel to
// the server action; the server creates the durable request before redirecting.
assert.match(packagesPanel, /<PackageInquiryActions/);
assert.match(packagesPanel, /packageCode=\{packageCode\}/);
assert.match(packageInquiryActions, /action=\{createPackagePaymentRequestAction\}/);
assert.match(packageInquiryActions, /name="packageCode"/);
assert.match(packageInquiryActions, /name="durationDays"/);
assert.match(packageInquiryActions, /name="locale"/);
assert.match(packageInquiryActions, /name="channel"/);
assert.match(packageInquiryActions, /useFormStatus/);
assert.match(
  packageInquiry,
  /new Intl\.NumberFormat\(locale,\s*\{\s*style: "unit",\s*unit: "day",\s*unitDisplay: "long",\s*\}\)\.format\(durationDays\)/,
);
assert.match(
  packageInquiry,
  /\.replaceAll\("%PACKAGE%", packageName\.trim\(\)\)[\s\S]*\.replaceAll\("%DURATION%", duration\)[\s\S]*\.replaceAll\("%PRICE%", price\?\.trim\(\) \|\| customPrice\)/,
);
assert.match(
  packagesPanel,
  /const whatsappHref = `\$\{whatsappUrl\}\?text=\$\{encodeURIComponent\(messageBody\)\}`/,
);
assert.match(
  packagesPanel,
  /const emailHref = `mailto:\$\{supportEmail\}\?subject=\$\{encodeURIComponent\(inquirySubject\)\}&body=\$\{encodeURIComponent\(messageBody\)\}`/,
);
assert.doesNotMatch(packagesShowcase, /packages-vend-selector/);
assert.match(packagesShowcase, /packages-vend-accessible-controls/);
assert.match(packagesShowcase, /IntersectionObserver/);
assert.match(packagesShowcase, /controlsRef\.current\.press\(index\)/);
assert.match(packagesShowcase, /controlsRef\.current\.insertCoin\(\)/);
assert.match(packagesShowcase, /data-can-phase/);
assert.match(packagesShowcase, /data-coin-phase/);
assert.match(
  packagesPanel,
  /pathname: "\/register", query: \{ audience: "employer" \}/,
);
assert.match(packagesScene, /<Canvas/);
assert.match(packagesScene, /REDUCED_MOTION/);
assert.match(packagesScene, /function PointerTracker\(\)/);
assert.match(packagesScene, /const isCloseUp = frame\.dolly > 0\.25/);
assert.match(packagesScene, /dpr=\{closeUp \? maxDpr : baseDpr\}/);
assert.match(
  packagesLive,
  /live\.motionUntil = REDUCED_MOTION && !CAPTURE \? clock\.time \+ VEND_DONE/,
);
assert.match(packagesLive, /sfx\.coin\(\)/);
// The scene no longer probes WebGL with a throwaway context (a second context
// can exhaust the hosted browser's budget before Canvas initialises). Failure
// handling moved to the error boundary in vend-machine.tsx plus the context
// guard in Scene.tsx, so assert on those instead.
assert.match(packagesMachine, /class SceneErrorBoundary/);
assert.match(packagesMachine, /getDerivedStateFromError/);
assert.match(packagesScene, /function WebGLContextGuard/);
assert.match(packagesScene, /"webglcontextlost"/);
assert.match(packagesMachine, /onUnavailable/);
assert.match(
  packagesMachine,
  /addEventListener\("pointerdown", unlock, true\)/,
);
assert.match(packagesMachine, /sound\.mode = "fx"/);
assert.match(packagesMachineControls, /unlockAudio\(\);\s*fn\(\)/);
assert.doesNotMatch(packagesPage, /number: "0[1-4]"/);
assert.doesNotMatch(packagesPlans, /HEADLINE|TAGLINE|PLAN_COLORS/);
assert.doesNotMatch(packagesMachineControls, /interactive\?/);
assert.match(packagesLabels, /getComputedStyle\(document\.documentElement\)/);
assert.match(packagesLabels, /texture\(2048, 768/);
assert.match(packagesLabels, /textScale = 1/);
assert.match(packagesLabels, /new THREE\.DataTexture/);
assert.match(packagesLabels, /export function makeFallbackLabels/);
assert.match(packagesScene, /makeFallbackLabels/);
assert.match(packagesLabels, /toLocaleUpperCase\(labels\.locale\)/);
assert.doesNotMatch(
  packagesLabels,
  /copy\.info|copy\.push|labels\.ic|labels\.flap/,
);
assert.doesNotMatch(packagesMachine, /labels\.ic|labels\.flap|IC_Y/);
assert.match(packagesLabels, /t\.anisotropy = 16/);
assert.match(packagesLabels, /rgba\(201,216,210,0\.16\)/);
assert.match(packagesLabels, /strokeStyle = "rgba\(4,12,10,0\.88\)"/);
assert.doesNotMatch(packagesLabels, /var\(--font-geist-/);
assert.match(css, /\.packages-vend-section/);
assert.match(css, /\.packages-vend-fallback/);
assert.equal(Object.keys(trMessages.PackagesPage.showcase.cards).length, 4);
assert.match(
  trMessages.PackagesPage.showcase.pricing.inquiryBody,
  /%PACKAGE%[\s\S]*%DURATION%[\s\S]*%PRICE%/,
);
assert.match(
  enMessages.PackagesPage.showcase.pricing.inquiryBody,
  /%PACKAGE%[\s\S]*%DURATION%[\s\S]*%PRICE%/,
);
assert.equal(
  trMessages.PackagesPage.showcase.scene.viewScope,
  "Jetonla Paketi Değiştir",
);
assert.equal(
  trMessages.PackagesPage.showcase.scene.insertCoin,
  "Jetonla Paketi Değiştir",
);
assert.equal(
  enMessages.PackagesPage.showcase.scene.viewScope,
  "Change Package with a Coin",
);
assert.doesNotMatch(packagesPage, /showcase\.status/);
assert.doesNotMatch(packagesShowcase, /packageStatus|priceDisclaimer/);
assert.doesNotMatch(packagesPanel, /packageStatus|priceDisclaimer/);
assert.doesNotMatch(css, /\.package-proposal-status|\.vend-panel-status|\.vend-panel-price-disclaimer/);
// The database-backed "job posting rights" catalog was removed from /packages;
// only its hero-bottom eyebrow survives. Guard against reintroducing it.
assert.doesNotMatch(packagesPage, /package-catalog-title|getActiveJobPackages/);
assert.doesNotMatch(packagesPage, /catalog\.(?:title|description|activeJobs|duration|days|empty|noDescription)/);
assert.doesNotMatch(css, /\.package-catalog-empty/);
// The vending machine's brand lockup ("İşBul KKTC · KARİYER PLATFORMU") was
// removed; the header already carries the brand.
assert.doesNotMatch(packagesShowcase, /packages-vend-mark|platformLabel/);
assert.doesNotMatch(packagesPage, /platformLabel/);
assert.doesNotMatch(css, /\.packages-vend-mark/);
assert.doesNotMatch(
  `${JSON.stringify(trMessages.PackagesPage)} ${JSON.stringify(enMessages.PackagesPage)}`,
  /platformLabel/,
);
assert.doesNotMatch(
  `${JSON.stringify(trMessages.PackagesPage.catalog)} ${JSON.stringify(enMessages.PackagesPage.catalog)}`,
  /"(?:title|description|activeJobs|duration|days|empty|noDescription)"/,
);
assert.doesNotMatch(
  `${JSON.stringify(trMessages.PackagesPage)} ${JSON.stringify(enMessages.PackagesPage)}`,
  /\b\d[\d,.]*\s*(?:TL|TRY|GBP|EUR|₺|£|€)/,
);
assert.match(packagesPage, /packagePricingDefaults/);
assert.match(packagePricing, /"tek-ilan": \{[\s\S]*?listingCount: 1,[\s\S]*?prices: \{ 1: 290, 7: 690, 30: 1290 \}/);
assert.match(packagePricing, /buyume: \{[\s\S]*?listingCount: 3,[\s\S]*?prices: \{ 1: 590, 7: 1390, 30: 2790 \}/);
assert.match(packagePricing, /profesyonel: \{[\s\S]*?listingCount: 5,[\s\S]*?prices: \{ 1: 890, 7: 2090, 30: 3990 \}/);
assert.match(packagePricing, /kurumsal: \{[\s\S]*?listingCount: null,[\s\S]*?prices: null/);
assert.doesNotMatch(
  `${packagesPage} ${JSON.stringify(trMessages.PackagesPage)} ${JSON.stringify(enMessages.PackagesPage)}`,
  /sample|demo|order|checkout|payment now|pay now|paket satın al|şimdi öde/i,
);

assert.match(dashboard, /getCandidateWorkspace/);
assert.match(companyDirectoryPage, /await connection\(\)/);
assert.match(profileForm, /saveCandidateProfile/);
assert.match(profileAction, /getCurrentUser/);
assert.match(profileAction, /candidateProfileUpdateSchema\.safeParse/);
assert.match(profileAction, /from\("candidate_profiles"\)\.upsert/);
// The name is not a `candidate_profiles` column; it must be written to
// `profiles.display_name`, the only column the `authenticated` UPDATE grant
// exposes besides `locale`.
assert.match(profileAction, /from\("profiles"\)\s*\n?\s*\.update\(\{ display_name:/);
assert.doesNotMatch(profileAction, /visibility\s*:/);
assert.match(
  candidateProfileBaseMigration,
  /visibility text not null default 'private'/,
);
assert.match(
  candidateProfileSectionsMigration,
  /revoke insert \(visibility\), update \(visibility\)/,
);
assert.match(userDal, /from\("candidate_profiles"\)/);
assert.match(profileSchema, /\.max\(140\)/);
assert.match(profileSchema, /\.max\(120\)/);
assert.match(profileSchema, /\.max\(40\)/);
assert.doesNotMatch(profileForm, /name="user_id"|name="userId"/);

// The candidate profile card is a single column: the intro stacks above the
// form. A stale two-column rule (0.8fr/1.2fr) once survived in the sheet and won
// on desktop, squeezing the form to ~292px and collapsing the CV-import text
// column into a 76px vertical tower. Pin the resolved layout so it cannot
// regress without a failing gate.
assert.match(
  css,
  /\.candidate-profile-card\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
  "the candidate profile card must resolve to a single column",
);
assert.doesNotMatch(
  css,
  /\.candidate-profile-card\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*0\.8fr\)/,
  "the stale two-column candidate profile card rule must stay removed",
);
// The dashboard renders the applications section; it must carry its own styles
// rather than falling back to unstyled markup.
assert.match(css, /\.candidate-applications\s*\{/);
assert.match(css, /\.candidate-application-list\s*\{/);
assert.match(css, /\.candidate-application-card\s*\{/);

const trCopy = JSON.stringify(trMessages);
const enCopy = JSON.stringify(enMessages);
for (const copy of [trCopy, enCopy]) {
  assert.doesNotMatch(copy, /demo|sample/i);
}

function keyShape(value) {
  if (Array.isArray(value)) return value.map(keyShape);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, keyShape(value[key])]),
    );
  }
  return typeof value;
}
assert.deepEqual(keyShape(trMessages), keyShape(enMessages));

assert.match(css, /--ink-2:\s*var\(--color-vanadium-800\)/);
assert.match(css, /--ink-3:\s*var\(--color-vanadium-700\)/);
assert.match(css, /--ink-4:\s*var\(--color-vanadium-600\)/);
assert.match(css, /--ring:\s*var\(--color-shade-green-700\)/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.doesNotMatch(css, /169\s*,\s*226\s*,\s*203/i);

function luminance(hex) {
  const channels = hex
    .replace("#", "")
    .match(/.{2}/g)
    .map((part) => Number.parseInt(part, 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrast(foreground, background) {
  const [high, low] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (high + 0.05) / (low + 0.05);
}
for (const [foreground, background, minimum] of [
  ["#171b1a", "#f5f2eb", 4.5],
  ["#414846", "#faf8f3", 4.5],
  ["#555d5a", "#faf8f3", 4.5],
  ["#b5bcb7", "#222827", 4.5],
  ["#9cbba7", "#222827", 4.5],
  ["#fffdf8", "#194435", 4.5],
  ["#123128", "#e2ece5", 4.5],
  ["#245845", "#faf8f3", 3],
  ["#9cbba7", "#222827", 3],
  ["#236746", "#e8f4ec", 4.5],
  ["#85520a", "#fff3d9", 4.5],
  ["#b42318", "#fdebe9", 4.5],
]) {
  assert.ok(contrast(foreground, background) >= minimum);
}

// Micro-labels must not shrink below the smallest design token (--type-caption =
// 0.6875rem = 11px). Mobile media queries used to drop kickers, footer labels and
// the brand mark to 7-9px, which the token test cannot see because it only reads
// the token value, never the literals. Assert the floor against the literals.
const captionFloorPx = 10;
const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
const undersized = [];
for (const [, value, unit] of cssWithoutComments.matchAll(
  /font-size:\s*([\d.]+)(px|rem)/g,
)) {
  const px = unit === "rem" ? Number(value) * 16 : Number(value);
  if (px < captionFloorPx) undersized.push(`${value}${unit} (${px}px)`);
}
for (const [, shorthand] of cssWithoutComments.matchAll(/(?:^|[\s;{])font:\s*([^;{}]+);/g)) {
  const size = shorthand.match(/(?:^|\s)([\d.]+)(px|rem)(?:\s*\/|\s)/);
  if (!size) continue;
  const px = size[2] === "rem" ? Number(size[1]) * 16 : Number(size[1]);
  if (px < captionFloorPx) undersized.push(`${size[1]}${size[2]} (${px}px)`);
}
assert.deepEqual(
  undersized,
  [],
  `font sizes below the ${captionFloorPx}px caption floor: ${undersized.join(", ")}`,
);

// Interactive controls must keep the 44px touch-target floor at every viewport.
// The header controls, sector chips and form fields once sat at 33-43px, which
// no other check could see because the literal is valid CSS. Resolve the media
// cascade for each target width and assert the *effective* value, so a later
// breakpoint cannot quietly shrink a control back below the floor.
function effectiveDeclarations(selector, width) {
  const collected = {};
  const visit = (text) => {
    let index = 0;
    while (index < text.length) {
      const open = text.indexOf("{", index);
      if (open === -1) break;
      const head = text.slice(index, open).trim();
      let depth = 1;
      let end = open + 1;
      while (end < text.length && depth > 0) {
        if (text[end] === "{") depth += 1;
        else if (text[end] === "}") depth -= 1;
        end += 1;
      }
      const body = text.slice(open + 1, end - 1);
      const max = head.match(/max-width:\s*(\d+)px/);
      const min = head.match(/min-width:\s*(\d+)px/);
      const applies =
        head.startsWith("@media") &&
        (!max || width <= Number(max[1])) &&
        (!min || width >= Number(min[1]));
      if (head.startsWith("@")) {
        if (applies) visit(body);
      } else {
        for (const one of head.split(",").map((part) => part.trim())) {
          if (one !== selector) continue;
          for (const [, property, value] of body.matchAll(
            /([\w-]+)\s*:\s*([^;]+);/g,
          )) {
            collected[property] = value.trim();
          }
        }
      }
      index = end;
    }
  };
  visit(cssWithoutComments);
  return collected;
}
const touchTargetSelectors = [
  ".mobile-menu-button",
  ".header-post",
  ".header-login",
  ".desktop-nav a",
  ".language-picker .language-switch",
  ".language-option",
  ".sector-filter-chip",
  ".sector-directory-trigger",
  ".show-more-row .button",
  ".modal-actions .button",
  ".application-form input",
  ".search-submit",
];
for (const width of [320, 390, 768, 1024, 1280]) {
  for (const selector of touchTargetSelectors) {
    const declarations = effectiveDeclarations(selector, width);
    const size = declarations["min-height"] ?? declarations.height;
    const pixels = size?.match(/^(\d+(?:\.\d+)?)px$/);
    if (!pixels) continue;
    assert.ok(
      Number(pixels[1]) >= 44,
      `${selector} must keep a 44px touch target at ${width}px, resolved ${size}`,
    );
  }
}

// The consent card is bottom-anchored and the header floats above the page, so
// an unconstrained card grew upward over the header controls on landscape phones
// and made them untappable. The mobile menu had the mirror problem: it ran past
// the fold with no way to scroll to its trailing links. Pin the caps and scroll.
for (const width of [320, 390, 1280]) {
  const card = effectiveDeclarations(".consent-card", width);
  assert.equal(card["overflow-y"], "auto");
  assert.match(
    card["max-height"] ?? "",
    /dvh/,
    `the consent card must cap its height against the viewport at ${width}px`,
  );
}
for (const width of [320, 390, 768, 1060, 1200]) {
  const nav = effectiveDeclarations(".mobile-nav", width);
  assert.equal(
    nav["overflow-y"],
    "auto",
    `the mobile menu must scroll at ${width}px`,
  );
  assert.match(nav["max-height"] ?? "", /dvh/);
}

// OAuth provider buttons: the brand blues (#4285f4, #0a91bd) leave the white
// label at ~3.5:1, below AA. Keep the darkened, accessible pair.
for (const [provider, background] of [
  ["google", "#1765cc"],
  ["linkedin_oidc", "#0b6a92"],
]) {
  assert.match(
    css,
    new RegExp(
      `data-provider="${provider}"\\]\\s*\\{[^}]*--provider-background:\\s*${background}`,
    ),
  );
  assert.ok(
    contrast("#fffdf8", background) >= 4.5 &&
      contrast("#ffffff", background) >= 4.5,
    `${provider} OAuth label must meet AA on the provider background`,
  );
}

// Motion layer contract. The site ships a GSAP + Lenis layer that must stay
// (a) lazy, so it cannot delay first paint, (b) opt-in per element, so a
// component without `data-reveal` is never hidden, and (c) fully disabled under
// `prefers-reduced-motion: reduce`. Each assertion below pins one of those
// properties; removing the feature must fail the gate, not silently pass.
const motionController = await read("src/components/motion/motion-controller.tsx");
const packageJson = JSON.parse(await read("package.json"));
assert.match(
  packageJson.dependencies.gsap ?? "",
  /^\^?3\./,
  "gsap must stay a runtime dependency of the motion layer",
);
assert.match(
  packageJson.dependencies.lenis ?? "",
  /^\^?1\./,
  "lenis must stay a runtime dependency of the motion layer",
);
assert.match(
  motionController,
  /import\("gsap"\)/,
  "GSAP must be loaded through a dynamic import so it stays out of the first paint",
);
assert.match(
  motionController,
  /prefers-reduced-motion:\s*reduce/,
  "the motion layer must opt out under prefers-reduced-motion",
);
assert.match(
  motionController,
  /prefersReducedMotion\(\)\s*\|\|\s*!supportsFinePointer/,
  "the desktop motion engine must not load on coarse-pointer touch devices",
);
assert.match(
  motionController,
  /supportsFinePointer[\s\S]{0,180}?\(hover: hover\) and \(pointer: fine\)/,
  "desktop motion must be gated by a real fine-pointer hover device",
);

assert.match(
  header,
  /<Logo\s+tone="dark"\s+priority\s*\/>/,
  "the visible header logo must be requested eagerly rather than lazy-loaded",
);
assert.match(
  logo,
  /loading=\{priority \? 'eager' : 'lazy'\}/,
  "only the above-the-fold brand mark should opt into eager loading",
);
assert.match(
  logo,
  /fetchPriority=\{priority \? 'high' : 'auto'\}/,
  "the header's single brand mark must receive high fetch priority",
);
assert.match(
  home,
  /home-hero-slide--primary/,
  "homepage hero images must declare an explicit primary role",
);
assert.match(
  home,
  /home-hero-slide--secondary/,
  "homepage hero images must declare an explicit secondary role",
);
assert.match(
  css,
  /\.home-page \.hero-photo-image\.home-hero-slide--secondary\s*\{[^}]*display:\s*none !important;[^}]*visibility:\s*hidden !important;/,
  "compact screens must keep every secondary hero slide out of paint and layout",
);
assert.match(
  css,
  /\.home-page \.hero-photo-image\.home-hero-slide--primary\s*\{[^}]*display:\s*block !important;[^}]*opacity:\s*1 !important;/,
  "compact screens must show the explicitly marked primary hero slide",
);
assert.match(
  css,
  /@media \(max-width: 430px\)[\s\S]*?\.site-header \.header-actions > form\.header-signout[\s\S]*?display: none !important;/,
  "compact headers must move sign-out and registration actions into the mobile menu",
);

// The preference can flip while the page is open. If the layer only checks it
// at mount, a later switch to `reduce` leaves the tilt's inline transform on
// the cards, which is both an a11y regression and what broke home.spec.ts.
assert.match(
  motionController,
  /addEventListener\("change",\s*onReduceChange\)/,
  "the motion layer must react to a runtime prefers-reduced-motion change",
);
assert.match(
  motionController,
  /clearProps:\s*"transform"/,
  "the tilt must clear its inline transform on pointerleave/teardown",
);
// A partially transparent card measures its text against the page behind it,
// which drops the consent labels below the contrast floor for the length of the
// entrance animation. The slide-in must not animate opacity.
const consentEntrance = css.match(
  /@keyframes consent-card-in\s*\{[^}]*\}[^}]*\}/,
)?.[0] ?? "";
assert.ok(
  consentEntrance,
  "the consent card must keep a `consent-card-in` entrance animation",
);
assert.doesNotMatch(
  consentEntrance,
  /opacity\s*:/,
  "the consent card entrance must not fade opacity: partial transparency breaks text contrast mid-animation",
);
assert.match(
  motionController,
  /REVEAL_SELECTOR\s*=\s*"\[data-reveal\]"/,
  "reveals must be opt-in via [data-reveal]",
);
assert.doesNotMatch(
  motionController,
  /autoAlpha/,
  "autoAlpha sets visibility:hidden, which would hide revealed content from the axe audit",
);
assert.match(localeLayout, /<MotionController\s*\/>/);
assert.match(localeLayout, /import \{ MotionController \}/);
assert.match(sectorCard, /data-reveal/);
assert.match(homeJourneys, /data-reveal/);
assert.match(signatureBanner, /data-reveal/);
assert.match(css, /@keyframes home-hero-photo-cycle/);
assert.match(
  css,
  /@keyframes hero-copy-enter/,
  "the hero copy intro must be a CSS animation so it plays before JavaScript loads",
);
assert.match(
  css,
  /animation:\s*hero-copy-enter[^;]*backwards/,
  "the hero intro must use `backwards` fill so each line is hidden during its delay",
);

// --- Consent layer -------------------------------------------------------
// A tracker that loads before a choice is made is the single highest-cost
// consent bug: it cannot be undone for the visitors already tracked. These
// assertions keep the "denied until told otherwise" invariant in the source,
// not only in a runtime test that a future edit could delete.
assert.match(
  consentModel,
  /consentCookieName\s*=\s*"ib_consent"/,
  "the server-readable consent cookie must keep its stable name",
);
assert.match(
  consentModel,
  /consentStorageKey\s*=\s*"isbulkkktc-cookie-consent-v3"/,
  "the consent storage key must be the v3 key",
);
assert.match(
  consentModel,
  /analytics:\s*false,\s*\n\s*marketing:\s*false/,
  "the undecided consent state must deny both optional categories",
);
assert.match(
  googleAnalytics,
  /analytics_storage:'denied'/,
  "Google consent mode must default analytics_storage to denied",
);
assert.doesNotMatch(
  googleAnalytics,
  /analytics_storage:'granted'/,
  "analytics_storage must never be granted before the visitor chooses",
);
assert.match(
  googleAnalytics,
  /if \(!enabled\) return null;/,
  "the GA loader must render nothing until analytics consent exists",
);
assert.match(
  googleAnalytics,
  /send_page_view:false/,
  "GA must not send the first page_view implicitly; the loader sends it after consent",
);
assert.match(
  googleAnalytics,
  /gtag\("event", "page_view"/,
  "the loader must send a page_view for each client-side navigation",
);
assert.match(
  consentBrowser,
  /SameSite=Lax/,
  "the consent cookie must be SameSite=Lax",
);
assert.match(
  consentBrowser,
  /removeItem\(consentStorageKey\)/,
  "withdrawing consent must clear the stored decision",
);
// The cookie is a second channel, not write-only. Writing it without reading it
// back would ask a visitor whose localStorage was cleared to decide again.
assert.match(
  consentBrowser,
  /consentStateFromCookie\(/,
  "the consent cookie must be read back, not only written",
);
assert.doesNotMatch(
  consentBrowser,
  /future\s+server-side\s+gating/,
  "the cookie must not be documented as an unused future channel",
);
assert.match(
  cookieConsent,
  /role="dialog"/,
  "the consent card must remain a labelled dialog for assistive tech",
);
// Accept, reject and save must be the same control. A filled "accept" next to a
// plain "reject" link is the classic dark pattern and is not valid consent.
assert.doesNotMatch(
  css,
  /\.consent-btn-primary/,
  "no consent button may be visually promoted over the others",
);
assert.doesNotMatch(
  css,
  /\.consent-btn-ghost/,
  "reject must not be styled as a secondary, de-emphasised control",
);
assert.match(
  cookieConsent,
  /legal\("cookies\.title"\)/,
  "the inline policy must read the same catalogue as the /cookies page",
);
for (const key of ["privacyLink", "withdraw", "openFullPolicy", "managePreferences"]) {
  assert.ok(
    typeof trMessages.Analytics[key] === "string",
    `the Turkish catalogue must define Analytics.${key}`,
  );
  assert.ok(
    typeof enMessages.Analytics[key] === "string",
    `the English catalogue must define Analytics.${key}`,
  );
}
for (const dead of ["regionLabel", "accept", "reject"]) {
  assert.ok(
    !(dead in trMessages.Analytics),
    `the unused Analytics.${dead} key should be removed, not left to drift`,
  );
}

console.log(
  `Source checks passed: ${expectedTokens.size} design tokens, uploaded photos and 16 original sector images with responsive optimization, real candidate/company entry points, private profile writes, six-locale routing with disclosed translation coverage, contrast and motion rules.`,
);
