import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, CalendarDays, Mail, MapPin, Phone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmployerLogo } from "@/components/jobs/employer-logo";
import { JobApplicationForm } from "@/components/jobs/job-application-form";
import { Link } from "@/i18n/navigation";
import {
  getDistrictMessageKey,
  getJobTypeMessageKey,
  getWorkplaceModeMessageKey,
  isRedundantJobSummary,
} from "@/features/jobs/presentation";
import type { AppLocale } from "@/i18n/routing";
import type { PublicJobListing } from "@/server/dal/jobs";
import { listMyResumes } from "@/server/dal/resumes";

function bulletLines(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export async function JobDetailExperience({
  locale,
  job,
  viewerContact,
  applicationContact,
}: {
  locale: AppLocale;
  job: PublicJobListing;
  viewerContact: { email: string | null; emailConfirmed: boolean } | null;
  applicationContact: { email: string | null; emailConfirmed: boolean } | null;
}) {
  const [t, searchCopy] = await Promise.all([
    getTranslations({ locale, namespace: "JobDetail" }),
    getTranslations({ locale, namespace: "HomeJobSearch" }),
  ]);

  const isActiveMember = viewerContact !== null;
  const summaryIsRedundant = job.summary
    ? isRedundantJobSummary(job.summary, job.description ?? "")
    : true;
  const companyPhone = isActiveMember ? job.company.phone?.trim() || null : null;
  const companyEmail = isActiveMember
    ? job.company.public_email?.trim() || null
    : null;
  const normalizedCompanyPhone = companyPhone?.replace(/[^\d+]/g, "") ?? "";
  const canCallCompany = /^\+?\d{7,15}$/.test(normalizedCompanyPhone);
  const companyStreetAddress = isActiveMember
    ? job.company.address?.trim() ?? ""
    : "";
  const companyMunicipality = job.company.municipality?.trim() ?? "";
  const companyFullAddress =
    isActiveMember && companyStreetAddress
      ? companyMunicipality &&
        !companyStreetAddress
          .toLocaleLowerCase()
          .includes(companyMunicipality.toLocaleLowerCase())
        ? `${companyStreetAddress}, ${companyMunicipality}`
        : companyStreetAddress
      : null;
  const companyPublicDistrict =
    companyMunicipality && companyMunicipality !== job.district
      ? companyMunicipality
      : null;
  const sourceListingHost =
    job.publication_source === "source_site" && job.source_listing_url
      ? new URL(job.source_listing_url).hostname
      : null;
  const sourceProfileHost = job.company.source_profile_url
    ? new URL(job.company.source_profile_url).hostname
    : null;
  const companyWebsiteHost = job.company.website
    ? new URL(job.company.website).hostname
    : null;
  const canShowEmployerLogo =
    job.publication_source === "source_site" && Boolean(job.company.logo_url);

  // Only an active candidate with a candidate profile can apply and attach a
  // resume. Active employers still see company contacts but not the candidate
  // application form or candidate-owned resume list.
  let resumes: Awaited<ReturnType<typeof listMyResumes>> = [];
  if (applicationContact) {
    try {
      resumes = (await listMyResumes()) ?? [];
    } catch {
      resumes = [];
    }
  }

  const responsibilities = bulletLines(job.responsibilities);
  const requirements = bulletLines(job.requirements);

  return (
    <div className="job-detail-page">
      <div className="page-container job-detail-content">
        <Link className="job-detail-back" href="/jobs">
          <ArrowLeft size={16} aria-hidden="true" />
          {t("backToListings")}
        </Link>
        <article className="job-detail-card">
          <header className="job-detail-header" data-reveal>
            <p className="jobs-section-kicker">{t("eyebrow")}</p>
            <h1>{job.title}</h1>
            <div className="job-detail-identity">
              {canShowEmployerLogo ? (
                <EmployerLogo
                  companyName={job.company.name}
                  logoUrl={job.company.logo_url}
                  className="job-detail-employer-logo"
                  sizes="76px"
                />
              ) : null}
              <div>
                <Link className="job-detail-company" href="/companies">
                  {job.company.name}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
                {job.company.categories.length > 0 ? (
                  <p className="job-detail-employer-category">
                    {job.company.categories.join(" · ")}
                  </p>
                ) : null}
              </div>
              <span className="job-detail-badge">
                {job.publication_source === "platform" ? t("platformBadge") : t("sourceBadge")}
              </span>
            </div>
            <div className="job-detail-facts">
              <span>
                <BriefcaseBusiness size={16} aria-hidden="true" />
                {searchCopy(getJobTypeMessageKey(job.job_type))}
              </span>
              <span>
                <MapPin size={16} aria-hidden="true" />
                {job.district
                  ? searchCopy(getDistrictMessageKey(job.district))
                  : t("locationNotSpecified")}
              </span>
              {job.workplace_mode ? (
                <span>
                  {searchCopy(getWorkplaceModeMessageKey(job.workplace_mode))}
                </span>
              ) : null}
              {job.published_at ? (
                <span className="job-detail-published-date">
                  <CalendarDays size={16} aria-hidden="true" />
                  {t("publishedOn", {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                    }).format(new Date(job.published_at)),
                  })}
                </span>
              ) : null}
            </div>
            {job.summary && !summaryIsRedundant ? (
              <p className="job-detail-summary">{job.summary}</p>
            ) : null}
          </header>

          <div className="job-detail-columns">
            <div className="job-detail-main">
              {job.description ? (
                <section className="job-detail-section" data-reveal>
                  <h2>{t("descriptionTitle")}</h2>
                  <p className="job-detail-body">{job.description}</p>
                </section>
              ) : null}
              {responsibilities.length > 0 ? (
                <section className="job-detail-section job-detail-section--bullets" data-reveal>
                  <h2>{t("responsibilitiesTitle")}</h2>
                  <ul className="job-detail-list">
                    {responsibilities.map((line, index) => (
                      <li key={index} className="job-detail-list-item">
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {requirements.length > 0 ? (
                <section className="job-detail-section job-detail-section--bullets" data-reveal>
                  <h2>{t("requirementsTitle")}</h2>
                  <ul className="job-detail-list">
                    {requirements.map((line, index) => (
                      <li key={index} className="job-detail-list-item">
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
            <aside className="job-detail-aside">
              {job.publication_source === "platform" &&
              (!isActiveMember || applicationContact) ? (
                <JobApplicationForm
                  contact={applicationContact}
                  jobId={job.id}
                  slug={job.slug}
                  jobTitle={job.title}
                  companyName={job.company.name}
                  resumes={resumes}
                />
              ) : null}
              <section className="job-detail-company-card">
                  <span>{t("companyLabel")}</span>
                  <strong>{job.company.name}</strong>
                  {job.company.profile_description ? (
                    <p>{job.company.profile_description}</p>
                  ) : null}
                  {companyWebsiteHost && job.company.website ? (
                    <p>
                      <ArrowUpRight size={15} aria-hidden="true" />
                      {t("companyWebsite")}:{" "}
                      <a href={job.company.website} target="_blank" rel="noopener noreferrer">
                        {companyWebsiteHost}
                      </a>
                    </p>
                  ) : null}
                {companyPhone ? (
                  <p>
                    <Phone size={15} aria-hidden="true" />
                    {t("companyPhone")}:{" "}
                    {canCallCompany ? (
                      <a href={`tel:${normalizedCompanyPhone}`}>{companyPhone}</a>
                    ) : (
                      companyPhone
                    )}
                  </p>
                ) : null}
                {companyEmail ? (
                  <p>
                    <Mail size={15} aria-hidden="true" />
                    {t("companyEmail")}:{" "}
                    <a href={`mailto:${companyEmail}`}>{companyEmail}</a>
                  </p>
                ) : null}
                {companyFullAddress ? (
                  <p>
                    <MapPin size={15} aria-hidden="true" />
                    {t("companyFullAddress")}: {companyFullAddress}
                  </p>
                ) : companyPublicDistrict ? (
                  <p>
                    <MapPin size={15} aria-hidden="true" />
                    {t("companyLocation")}: {companyPublicDistrict}
                  </p>
                ) : null}
                {!isActiveMember ? (
                  <div className="job-detail-contact-gate">
                    <p>{t("contactsMembersOnly")}</p>
                    <div className="job-detail-contact-gate-actions">
                      <Link
                        className="job-detail-company-link"
                        href={`/login?next=${encodeURIComponent(`/jobs/${job.slug}`)}`}
                      >
                        {t("contactSignIn")}
                      </Link>
                      <Link
                        className="job-detail-company-link"
                        href={`/register?next=${encodeURIComponent(`/jobs/${job.slug}`)}`}
                      >
                        {t("contactSignUp")}
                      </Link>
                    </div>
                  </div>
                ) : null}
                <div className="job-detail-company-links">
                  <Link className="job-detail-company-link" href="/companies">
                    {t("companyDirectoryLink")}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                  {job.publication_source === "source_site" && job.company.source_profile_url ? (
                    <a
                      aria-label={`${sourceProfileHost} — ${t("sourceAttributionLink")}`}
                      className="job-detail-source-link"
                      href={job.company.source_profile_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {sourceProfileHost}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ) : null}
                  {job.publication_source === "source_site" && job.source_listing_url ? (
                    <a
                      aria-label={`${sourceListingHost} — ${t("sourceAttributionLink")}`}
                      className="job-detail-source-link"
                      href={job.source_listing_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {sourceListingHost}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </section>
            </aside>
          </div>
        </article>
      </div>
    </div>
  );
}
