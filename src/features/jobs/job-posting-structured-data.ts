import { toJobDescriptionHtml } from "@/content/ai-visibility/job-description-html";
import { jobLocationPostalAddress } from "@/content/ai-visibility/postal-codes";
import { regionNames, SITE_NAME } from "@/content/ai-visibility/site";
import { routing } from "@/i18n/routing";
import { cleanPublicJobText } from "./presentation";
import { getLocalizedPageUrl } from "@/lib/seo";
import type { PublicJobListing } from "@/server/dal/jobs";
import { resolveJobDateModified } from "./job-modified-at";

const employmentTypeByJobType: Partial<Record<
  PublicJobListing["job_type"],
  string
>> = {
  full_time: "FULL_TIME",
  part_time: "PART_TIME",
  contract: "CONTRACTOR",
  temporary: "TEMPORARY",
  internship: "INTERN",
  freelance: "CONTRACTOR",
};

const REMOTE_WORKPLACE_MODE = "remote";

// Northern Cyprus is not an ISO 3166-1 country code, so the postal address
// carries the district as both locality and region and names the area in the
// address text. The country code and the area name come from the shared site
// data so this graph cannot disagree with the organization graph.
const AREA_NAME = regionNames.tr;

// `streetAddress` and `baseSalary` are deliberately absent. A listing records
// no street and no salary, and neither may be invented: Google's JobPosting
// reference marks `baseSalary` "as provided by the employer (not an estimate)"
// and says only employers can supply it, while a fabricated `streetAddress`
// would pin the wrong location. Both are *recommended*, not required — only
// `addressCountry` is required inside `jobLocation.address` — so omitting them
// leaves the posting valid. `postalCode` IS present because the KKTC postal
// authority publishes one per district centre; the country-level code stands in
// when a listing names no district (its locality is then the country too, so the
// pair stays consistent). See
// https://developers.google.com/search/docs/appearance/structured-data/job-posting
//
// The shape lives in `postal-codes.ts` (a pure module) rather than here, because
// this file is `server-only` and the address cannot be unit-tested through it.

/**
 * Builds the schema.org JobPosting graph for a public listing so Google Jobs and
 * answer engines can index individual vacancies. Returns a plain object; the
 * caller serialises it into a JSON-LD script tag.
 */
export function buildJobPostingStructuredData({
  job,
  baseUrl,
}: {
  job: PublicJobListing;
  baseUrl: URL;
}) {
  // Google Jobs requires the description in HTML, with paragraph breaks; the
  // imported listings are a single collapsed line, so the raw text is reflowed
  // into `<p>`/`<ul>` here (see `toJobDescriptionHtml`).
  const description = toJobDescriptionHtml(
    cleanPublicJobText(job.description) ??
      cleanPublicJobText(job.summary) ??
      job.title,
  );
  // Listings are stored in Turkish and served identically under every locale
  // prefix, so the JobPosting URL must be the default-locale canonical the page
  // itself declares; a per-locale URL here would point Google Jobs at a copy
  // that canonicalises elsewhere.
  const canonicalUrl = getLocalizedPageUrl(
    routing.defaultLocale,
    `/jobs/${job.slug}`,
    baseUrl,
  ).toString();

  const isRemote = job.workplace_mode === REMOTE_WORKPLACE_MODE;

  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    "@id": `${canonicalUrl}#jobposting`,
    title: job.title,
    description,
    identifier: {
      "@type": "PropertyValue",
      name: SITE_NAME,
      value: job.id,
    },
    datePosted: job.published_at,
    dateModified: resolveJobDateModified(job.modified_at, job.published_at),
    validThrough: job.expires_at,
    ...(employmentTypeByJobType[job.job_type]
      ? { employmentType: employmentTypeByJobType[job.job_type] }
      : {}),
    // Only a platform listing has an on-site application form; an imported
    // listing's canonical URL is this page, which offers no apply action, so
    // claiming `directApply` there would assert an experience the page lacks.
    directApply: job.publication_source === "platform",
    url: canonicalUrl,
    hiringOrganization: {
      "@type": "Organization",
      name: job.company.name,
      ...(job.company.website ? { sameAs: job.company.website } : {}),
      ...(job.company.logo_url ? { logo: job.company.logo_url } : {}),
    },
    ...(isRemote
      ? {
          jobLocationType: "TELECOMMUTE",
          applicantLocationRequirements: {
            "@type": "Country",
            name: AREA_NAME,
          },
        }
      : {
          jobLocation: {
            "@type": "Place",
            address: jobLocationPostalAddress(job.district),
          },
        }),
  };
}
