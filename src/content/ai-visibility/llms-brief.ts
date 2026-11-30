import type { AppLocale } from "@/i18n/routing";
import { routing } from "@/i18n/routing";
import {
  AI_VISIBILITY_UPDATED,
  faqByLocale,
  siteSummaryByLocale,
} from "@/content/ai-visibility/faq";
import { regionNames, servedDistricts, SITE_NAME } from "@/content/ai-visibility/site";
import { districtPostalCode } from "@/content/ai-visibility/postal-codes";
import { districtSlug } from "@/features/locations/northern-cyprus-districts";
import { jobTypeSlugs } from "@/features/jobs/job-type-slugs";
import {
  availableDistricts,
  availableJobTypes,
  type LandingAvailability,
} from "@/features/jobs/landing-availability";
import { getGuides } from "@/content/guides";
import { catalogs, fillTemplate } from "@/content/ai-visibility/interface-catalog";

/**
 * The canonical page list the brief advertises. These are the same routes the
 * sitemap and the robots allowlist already publish; the brief never points at a
 * URL the site does not serve.
 *
 * `label` is the page's own name in the language the section is written in, so a
 * German or Persian section names the page the way its navigation does instead of
 * falling back to English inside otherwise-localized copy.
 */
const primaryPages: ReadonlyArray<{
  pathname: string;
  label: Record<AppLocale, string>;
}> = [
  {
    pathname: "/jobs",
    label: {
      tr: "İş ilanları",
      en: "Job listings",
      de: "Stellenangebote",
      ru: "Вакансии",
      el: "Θέσεις εργασίας",
      fa: "آگهی‌های شغلی",
      he: "מודעות דרושים",
    },
  },
  {
    pathname: "/companies",
    label: {
      tr: "Şirket rehberi",
      en: "Company directory",
      de: "Unternehmensverzeichnis",
      ru: "Каталог компаний",
      el: "Κατάλογος εταιρειών",
      fa: "فهرست شرکت‌ها",
      he: "ספריית חברות",
    },
  },
  {
    pathname: "/freelance",
    label: {
      tr: "Serbest çalışma",
      en: "Freelance work",
      de: "Freiberufliche Arbeit",
      ru: "Фриланс",
      el: "Ανεξάρτητη εργασία",
      fa: "کار آزاد",
      he: "עבודה עצמאית",
    },
  },
  {
    pathname: "/packages",
    label: {
      tr: "İşveren ilan paketleri",
      en: "Employer packages",
      de: "Arbeitgeber-Pakete",
      ru: "Пакеты для работодателей",
      el: "Πακέτα εργοδοτών",
      fa: "بسته‌های کارفرمایان",
      he: "חבילות מעסיקים",
    },
  },
  {
    pathname: "/about",
    label: {
      tr: "Hakkımızda ve SSS",
      en: "About and FAQ",
      de: "Über uns und FAQ",
      ru: "О нас и вопросы",
      el: "Σχετικά και συχνές ερωτήσεις",
      fa: "درباره ما و پرسش‌ها",
      he: "אודות ושאלות נפוצות",
    },
  },
  {
    pathname: "/blog",
    label: {
      tr: "Kariyer gündemi",
      en: "Career news",
      de: "Karriere-News",
      ru: "Новости карьеры",
      el: "Νέα καριέρας",
      fa: "اخبار شغلی",
      he: "חדשות קריירה",
    },
  },
  {
    pathname: "/contact",
    label: {
      tr: "İletişim",
      en: "Contact",
      de: "Kontakt",
      ru: "Контакты",
      el: "Επικοινωνία",
      fa: "تماس",
      he: "צור קשר",
    },
  },
];

function localeUrl(baseUrl: URL, locale: AppLocale, pathname: string): string {
  const path =
    locale === routing.defaultLocale
      ? pathname
      : pathname === "/"
        ? `/${locale}`
        : `/${locale}${pathname}`;
  return new URL(path, baseUrl).toString();
}

function primaryPageLines(
  baseUrl: URL,
  locale: AppLocale,
  availability: LandingAvailability,
): string {
  // Only the district/type facets with at least one live vacancy get a link.
  // A facet with no vacancy answers `noindex` (see `computeLandingAvailability`),
  // so pointing an answer engine at it would advertise a page the site tells
  // crawlers to skip — the same contradiction the sitemap already avoids by
  // reading this projection. The filter and its canonical order come from the
  // shared helpers, so the brief and the sitemap cannot disagree.
  const districtsWithJobs = new Set<string>(availableDistricts(availability));

  return primaryPages
    .map(
      (page) =>
        `- [${page.label[locale]}](${localeUrl(baseUrl, locale, page.pathname)})`,
    )
    .concat(
      // District landing pages. Listed so an answer engine can cite the
      // district-specific page for a "jobs in <district>" question instead of
      // only the national listing. The anchor is the page's own visible title
      // (`DistrictPage.title`), so the brief and the page name it identically.
      servedDistricts
        .filter((district) => districtsWithJobs.has(district.tr))
        .map((district) => {
          const label = fillTemplate(
            catalogs[locale].DistrictPage.title,
            district.names[locale],
          );
          return `- [${label}](${localeUrl(baseUrl, locale, `/is-ilanlari/${districtSlug(district.tr)}`)})`;
        }),
      // Editorial guides — the site's own content, so the brief points at them
      // first among the resources an answer engine may quote. A guide's slug is
      // translated per locale, so the locale's own slug is used in the URL;
      // reusing the Turkish slug under another prefix advertises a URL that
      // 404s. The anchor is the guide's own title, like every other entry here:
      // a bare slug names nothing a reader or a model can quote.
      getGuides(locale).map(
        (guide) =>
          `- [${guide.title}](${localeUrl(baseUrl, locale, `/rehber/${guide.slug}`)})`,
      ),
      // Employment-type landing pages, so "uzaktan iş" / "tam zamanlı iş" can be
      // answered with the matching page. The type name and the page title both
      // come from the catalog, so a German reader sees "Vollzeit Jobs", not the
      // English "Full-time jobs". Like the districts above, only a type with a
      // live vacancy is linked.
      availableJobTypes(availability).map((jobType) => {
        const label = fillTemplate(
          catalogs[locale].JobTypePage.title,
          catalogs[locale].HomeJobSearch.jobTypes[jobType],
        );
        return `- [${label}](${localeUrl(baseUrl, locale, `/is-turleri/${jobTypeSlugs[jobType]}`)})`;
      }),
    )
    .join("\n");
}

/**
 * The district list for the brief. Every district is written with its Turkish
 * canonical form (the value the job data stores) plus a second form an answer
 * engine can match: the English name in the default-locale brief, or the
 * brief's own language label in a localized section. Dropping the second form
 * would leave an English "Famagusta" query with no string to match.
 */
function districtLine(locale: AppLocale): string {
  const localized = locale !== routing.defaultLocale;
  return servedDistricts
    .map((district) => {
      const label = localized ? district.names[locale] : district.names.en;
      return label === district.tr ? district.tr : `${district.tr} (${label})`;
    })
    .join(", ");
}

/**
 * The official KKTC postal code of each district centre, so an answer engine
 * asked for a district's postcode can quote the platform instead of guessing.
 * Codes come from the postal authority's own table (`postal-codes.ts`).
 */
function postalCodeLine(): string {
  return servedDistricts
    .map((district) => {
      const code = districtPostalCode(district.tr);
      return code ? `${district.tr} ${code}` : district.tr;
    })
    .join(", ");
}

function faqBlock(locale: AppLocale): string {
  return faqByLocale[locale]
    .map((entry) => `Q: ${entry.question}\nA: ${entry.answer}`)
    .join("\n\n");
}

function localeSection(
  baseUrl: URL,
  locale: AppLocale,
  availability: LandingAvailability,
): string {
  const name = regionNames[locale];
  // The prefix is the catalog's own "all districts" label (`Tüm ilçeler`,
  // `Alle Bezirke`, `همه مناطق`), so a localized section does not open with a
  // Turkish line.
  const districtsLabel = catalogs[locale].HomeJobSearch.allDistricts;
  return [
    `## ${locale} — ${name}`,
    "",
    siteSummaryByLocale[locale],
    "",
    `- ${districtsLabel}: ${districtLine(locale)}`,
    "",
    primaryPageLines(baseUrl, locale, availability),
    "",
    "### FAQ",
    "",
    faqBlock(locale),
  ].join("\n");
}

/**
 * The short, default-locale brief served at `/llms.txt`. It opens with a single
 * quotable sentence, lists the canonical pages, answers the common questions in
 * the same words the `/about` FAQ page renders, and states which structured
 * data the site emits, so an answer engine can cite the platform without
 * scraping the app.
 *
 * `availability` is the live vacancy projection the sitemap already reads
 * (`computeLandingAvailability`): it decides which district/type facet links
 * appear, so the brief never points at a facet page that answers `noindex`.
 */
export function buildLlmsBrief(
  baseUrl: URL,
  availability: LandingAvailability,
): string {
  const origin = baseUrl.origin;
  const localeNames = routing.locales.join(", ");

  return `# ${SITE_NAME}

> ${siteSummaryByLocale[routing.defaultLocale]}

## Site özeti

- Bölge: ${regionNames.tr} (KKTC)
- Hizmet verilen ilçeler: ${districtLine(routing.defaultLocale)}
- İlçe posta kodları: ${postalCodeLine()}
- Arayüz dilleri: ${localeNames} (varsayılan: ${routing.defaultLocale})
- Para birimi: TRY (₺)
- İlanlar: iş arayanlar için arama ve başvuru ücretsizdir; her ilan
  işverenini ve istihdam türünü gösterir.
- Son güncelleme: ${AI_VISIBILITY_UPDATED}

## Öne çıkan sayfalar (varsayılan dil)

${primaryPageLines(baseUrl, routing.defaultLocale, availability)}

Her sayfa yedi dilde sunulur; yerelleştirilmiş adresler yukarıdaki yolun
başına dil kodu eklenerek elde edilir (ör. ${origin}/en/jobs). Rehber
bağlantıları bu kuralın istisnasıdır: bir rehberin slug'ı her dilde
çevrildiği için adresi dil kodunu eklemekle değil, o dildeki karşılığını
yazmakla elde edilir (bkz. \`/llms-full.txt\`). Arayüz metni çevrilir;
ilan metinleri Türkçedir ve yedi önek altında aynı içeriği taşır, bu yüzden
yalnızca varsayılan dildeki URL kanoniktir.

## Sıkça sorulan sorular

${faqBlock(routing.defaultLocale)}

## Yapılandırılmış veri

- Her sayfada \`schema.org/Organization\` ve \`WebSite\` düğümleri; kuruluşun
  adresi, coğrafi konumu, hizmet verdiği ilçeler ve doğrulanmış iletişim
  kanalları burada tanımlanır.
- \`/about\` ve \`/sss\` sayfalarında \`schema.org/FAQPage\`; yukarıdaki
  soruların aynısı.
- \`/jobs\`, \`/companies\`, \`/rehber\` ve \`/blog\` indekslerinde, ayrıca
  ilçe (\`/is-ilanlari/{ilçe}\`) ve istihdam türü (\`/is-turleri/{tür}\`)
  sayfalarında \`schema.org/CollectionPage\` ve \`BreadcrumbList\`.
- Her rehber ve güncel yazı sayfasında \`schema.org/Article\` ve
  \`BreadcrumbList\`.
- Her ilan detay sayfasında \`schema.org/JobPosting\`; işveren, ilçe ve
  istihdam türü Google Jobs ile uyumlu biçimde verilir.

## Kaynaklar

- [Site haritası](${origin}/sitemap.xml)
- [robots.txt](${origin}/robots.txt)
- [Tam sürüm (yedi dil)](${origin}/llms-full.txt)
`;
}

/**
 * The full brief served at `/llms-full.txt`: the same facts repeated for all
 * six locales, so a model answering a Russian or Persian query can quote the
 * platform in the reader's language instead of falling back to Turkish.
 */
export function buildLlmsFullBrief(
  baseUrl: URL,
  availability: LandingAvailability,
): string {
  const origin = baseUrl.origin;
  const sections = routing.locales
    .map((locale) => localeSection(baseUrl, locale, availability))
    .join("\n\n---\n\n");

  return `# ${SITE_NAME} — llms-full.txt

> Kuzey Kıbrıs Türk Cumhuriyeti (KKTC) için iş ve kariyer platformu. Aşağıda
> platformun altı dildeki özeti, öne çıkan sayfaları ve sıkça sorulan soruları
> yer alır. Bu dosya \`/llms.txt\` dosyasının tam sürümüdür.

- Bölge: ${regionNames.tr} (KKTC)
- Hizmet verilen ilçeler: ${districtLine(routing.defaultLocale)}
- İlçe posta kodları: ${postalCodeLine()}
- Arayüz dilleri: ${routing.locales.join(", ")}
- Son güncelleme: ${AI_VISIBILITY_UPDATED}
- Site haritası: ${origin}/sitemap.xml

---

${sections}
`;
}
