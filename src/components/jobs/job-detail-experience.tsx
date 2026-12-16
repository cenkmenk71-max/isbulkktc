import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, CalendarDays, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmployerLogo } from "@/components/jobs/employer-logo";
import { JobApplicationForm } from "@/components/jobs/job-application-form";
import { Link } from "@/i18n/navigation";
import {
  getDistrictMessageKey,
  getJobTypeMessageKey,
  getWorkplaceModeMessageKey,
  isRedundantJobSummary,
  cleanPublicJobText,
  splitPublicJobCopySections,
} from "@/features/jobs/presentation";
import type { AppLocale } from "@/i18n/routing";
import type { PublicJobListing } from "@/server/dal/jobs";
import { listMyResumes } from "@/server/dal/resumes";

function normaliseContactPhone(phone: string): { tel: string; whatsapp: string } {
  const cleaned = phone.trim().replace(/[^0-9+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  const international = cleaned.startsWith("+")
    ? cleaned
    : digits.startsWith("90")
      ? `+${digits}`
      : digits.startsWith("0")
        ? `+90${digits.slice(1)}`
        : `+${digits}`;
  const whatsapp = digits.startsWith("90")
    ? digits
    : digits.startsWith("0")
      ? `90${digits.slice(1)}`
      : `90${digits}`;
  return { tel: `tel:${international}`, whatsapp: `https://wa.me/${whatsapp}` };
}

function bulletLines(
  value: string | null | undefined,
  alreadyShown: string[] = [],
): string[] {
  const visibleText = cleanPublicJobText(value);
  if (!visibleText) return [];
  const existing = new Set(
    alreadyShown.map((line) => line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr")),
  );
  const seen = new Set<string>();
  return visibleText
    .split(/\n+|\s*•\s*/)
    .map((line) => line.trim())
    .filter((line) => {
      const key = line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr");
      if (!key || existing.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export async function JobDetailExperience({
  locale,
  job,
  viewerContact,
  applicationContact,
  isAuthenticatedMember,
}: {
  locale: AppLocale;
  job: PublicJobListing;
  viewerContact: { email: string | null; emailConfirmed: boolean } | null;
  applicationContact: { email: string | null; emailConfirmed: boolean } | null;
  isAuthenticatedMember: boolean;
}) {
  const [t, searchCopy] = await Promise.all([
    getTranslations({ locale, namespace: "JobDetail" }),
    getTranslations({ locale, namespace: "HomeJobSearch" }),
  ]);

  const canViewEmployerContacts = viewerContact !== null;
  const summary = cleanPublicJobText(job.summary);
  const description = cleanPublicJobText(job.description);
  const summaryIsRedundant = summary
    ? isRedundantJobSummary(summary, description ?? "")
    : true;
  const companyPhone = canViewEmployerContacts ? job.company.phone?.trim() || null : null;
  const companyEmail = canViewEmployerContacts
    ? job.company.public_email?.trim() || null
    : null;
  const normalizedCompanyPhone = companyPhone?.replace(/[^\d+]/g, "") ?? "";
  const canCallCompany = /^\+?\d{7,15}$/.test(normalizedCompanyPhone);
  const companyStreetAddress = canViewEmployerContacts
    ? job.company.address?.trim() ?? ""
    : "";
  const companyMunicipality = job.company.municipality?.trim() ?? "";
  const companyFullAddress =
    canViewEmployerContacts && companyStreetAddress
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
  const companyWebsiteHost = job.company.website
    ? new URL(job.company.website).hostname
    : null;
  const companySourceProfileUrl = job.company.source_profile_url;
  const originalListingUrl =
    job.publication_source === "source_site" ? job.source_listing_url : null;
  const canShowEmployerLogo = Boolean(job.company.logo_url);
  const workLocation = cleanPublicJobText(job.work_location_address);
  const applicationPhone = job.application_contact_phone?.trim() || null;
  const applicationEmail = job.application_contact_email?.trim() || null;
  const applicationUrl = job.application_url?.trim() || null;
  const rawApplicationContactName = cleanPublicJobText(job.application_contact_name);
  const applicationContactName = rawApplicationContactName &&
    !job.company.name.toLocaleLowerCase("tr").includes(rawApplicationContactName.toLocaleLowerCase("tr"))
      ? rawApplicationContactName
      : null;
  const applicationInstructions = cleanPublicJobText(job.application_instructions);
  const applicationPhoneLinks = applicationPhone
    ? normaliseContactPhone(applicationPhone)
    : null;
  const applicationSupportsWhatsApp =
    applicationInstructions?.toLocaleLowerCase().includes("whatsapp") ?? false;
  const companyProfileDescription = cleanPublicJobText(job.company.profile_description);
  const hasPublicApplicationContact = Boolean(
    applicationPhone ||
    applicationEmail ||
    applicationUrl ||
    applicationInstructions ||
    applicationContactName,
  );
  const hasCompanyPublicDetails = Boolean(
    companyProfileDescription ||
    (companyWebsiteHost && job.company.website) ||
    companySourceProfileUrl ||
    originalListingUrl ||
    companyPhone ||
    companyEmail ||
    companyFullAddress ||
    companyPublicDistrict,
  );
  const shouldShowApplicationForm =
    job.publication_source === "platform" &&
    (!isAuthenticatedMember || canViewEmployerContacts);
  const shouldShowAside =
    shouldShowApplicationForm ||
    hasPublicApplicationContact ||
    hasCompanyPublicDetails;
  const workLocationIsSpecific = Boolean(
    workLocation &&
    !workLocation.includes(";") &&
    !workLocation.toLocaleLowerCase().includes("hangi şubede") &&
    !workLocation.toLocaleLowerCase().includes("açık adresi kaynak ilanda belirtilmemiş") &&
    !/^(?:girne|lefkoşa|mağusa|gazimağusa),?\s*(?:merkez|kktc)/i.test(workLocation) &&
    /(?:sokak|caddesi|cadde|havalimanı|\b[0-9a-z]{4}\+[0-9a-z]{2}\b|ata tower)/i.test(workLocation)
  );
  const workLocationMapUrl = workLocationIsSpecific && workLocation
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(workLocation)}`
    : null;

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

  const descriptionSections = splitPublicJobCopySections(description);
  const displayDescription = descriptionSections.description;
  const alreadyShown = [displayDescription, summary].filter((value): value is string => Boolean(value));
  const responsibilities = bulletLines(
    [...descriptionSections.responsibilities, job.responsibilities ?? ""].join("\n"),
    alreadyShown,
  );
  const requirements = bulletLines(
    [...descriptionSections.requirements, job.requirements ?? ""].join("\n"),
    [...alreadyShown, ...responsibilities],
  );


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
            </div>
            <div className="job-detail-facts">
              {job.job_type !== "unspecified" ? (
                <span>
                  <BriefcaseBusiness size={16} aria-hidden="true" />
                  {searchCopy(getJobTypeMessageKey(job.job_type))}
                </span>
              ) : null}
              {workLocation || job.district ? (
                <span className="job-detail-work-location">
                  <MapPin size={16} aria-hidden="true" />
                  {workLocation ?? searchCopy(getDistrictMessageKey(job.district!))}
                  {workLocationMapUrl ? (
                    <a
                      className="job-detail-map-link"
                      href={workLocationMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("workLocationLabel")}
                    >
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  ) : null}
                </span>
              ) : null}
              {job.workplace_mode && job.workplace_mode !== "unspecified" ? (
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
            {summary && !summaryIsRedundant ? (
              <p className="job-detail-summary">{summary}</p>
            ) : null}
          </header>

          <div className={`job-detail-columns${shouldShowAside ? "" : " job-detail-columns--full-width"}`}>
            <div className="job-detail-main">
              {displayDescription ? (
                <section className="job-detail-section" data-reveal>
                  <h2>{t("descriptionTitle")}</h2>
                  <p className="job-detail-body">{displayDescription}</p>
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
            {shouldShowAside ? (
              <aside className="job-detail-aside">
                {shouldShowApplicationForm ? (
                  <JobApplicationForm
                    contact={applicationContact}
                    jobId={job.id}
                    slug={job.slug}
                    jobTitle={job.title}
                    companyName={job.company.name}
                    resumes={resumes}
                  />
                ) : null}
                {hasPublicApplicationContact ? (
                  <section className="job-application-contact-card">
                    <span className="job-application-contact-eyebrow">
                      {t("applicationContactTitle")}
                    </span>
                    {applicationContactName ? (
                      <strong>{applicationContactName}</strong>
                    ) : null}
                    {applicationInstructions ? (
                      <p className="job-application-contact-instructions">
                        {applicationInstructions}
                      </p>
                    ) : null}
                    {applicationPhone && applicationPhoneLinks ? (
                      <div className="job-application-contact-actions">
                        <a href={applicationPhoneLinks.tel}>
                          <Phone size={15} aria-hidden="true" />
                          {t("callToApply")}: {applicationPhone}
                        </a>
                        {applicationSupportsWhatsApp ? (
                          <a
                            href={applicationPhoneLinks.whatsapp}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle size={15} aria-hidden="true" />
                            {t("whatsappToApply")}
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                    {applicationEmail ? (
                      <a className="job-application-contact-link" href={`mailto:${applicationEmail}`}>
                        <Mail size={15} aria-hidden="true" />
                        {t("emailToApply")}: {applicationEmail}
                      </a>
                    ) : null}
                    {applicationUrl ? (
                      <a
                        className="job-application-contact-link"
                        href={applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ArrowUpRight size={15} aria-hidden="true" />
                        {t("openApplicationForm")}
                      </a>
                    ) : null}
                  </section>
                ) : null}
                {hasCompanyPublicDetails ? (
                  <section className="job-detail-company-card">
                    <span>{t("companyLabel")}</span>
                    {companyProfileDescription ? <p>{companyProfileDescription}</p> : null}
                    {companySourceProfileUrl ? (
                      <a
                        aria-label={t("companySourceProfileLink")}
                        className="job-detail-source-link"
                        href={companySourceProfileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
                    ) : null}
                    {originalListingUrl ? (
                      <a
                        aria-label={t("originalListingLink")}
                        className="job-detail-source-link"
                        href={originalListingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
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
                  </section>
                ) : null}
              </aside>
            ) : null}
          </div>
        </article>
      </div>
    </div>
  );
}
