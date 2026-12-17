import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Building2 } from "lucide-react";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { CompanyProfileReviewForm } from "@/features/companies/company-profile-review-form";
import { CompanyVerificationReviewForm } from "@/features/companies/company-verification-review-form";
import { CompanyOwnerAssignmentForm } from "@/features/companies/company-owner-assignment-form";
import { getAdminCompanyProfileReviewQueues } from "@/server/dal/companies";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { DeleteCompanyButton } from "./delete-company-button";
import { AiPreCheckButton } from "@/features/admin/ai-pre-check-button";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { Link } from "@/i18n/navigation";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type CompanyProfileReviewPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    submissionsPage?: string | string[];
    companiesPage?: string | string[];
  }>;
};

function firstQueryValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function parsePage(value: string | string[] | undefined): number {
  const parsed = Number.parseInt(firstQueryValue(value), 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? Math.min(parsed, 100_000)
    : 1;
}

export default async function CompanyProfileReviewPage({
  params,
  searchParams,
}: CompanyProfileReviewPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  if (!locale) notFound();

  setRequestLocale(locale);
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return (
      <main className="company-review-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const search = firstQueryValue(query.q).trim().slice(0, 80);
  const requestedStatus = firstQueryValue(query.status);
  const verificationStatus =
    requestedStatus === "pending" ||
    requestedStatus === "rejected" ||
    requestedStatus === "verified"
      ? requestedStatus
      : "all";

  const [queues, copy] = await Promise.all([
    getAdminCompanyProfileReviewQueues({
      search,
      verificationStatus,
      submissionsPage: parsePage(query.submissionsPage),
      companiesPage: parsePage(query.companiesPage),
    }),
    getTranslations("CompanyReview"),
  ]);
  const {
    submissions,
    submissionCount,
    submissionPage,
    submissionPageCount,
    verifications,
    verificationCount,
    verificationPage,
    verificationPageCount,
    unassignedApplicationCompanies,
    unassignedApplicationCompanyCount,
  } = queues;

  const verificationStatusLabel = (status: string) =>
    status === "pending"
      ? copy("verificationPending")
      : status === "verified"
        ? copy("verificationVerified")
        : copy("verificationRejected");

  const companyPageHref = (page: number) => ({
    pathname: "/admin/company-profiles" as const,
    query: {
      q: search || undefined,
      status: verificationStatus === "all" ? undefined : verificationStatus,
      companiesPage: page,
      submissionsPage: submissionPage === 1 ? undefined : submissionPage,
    },
  });
  const submissionPageHref = (page: number) => ({
    pathname: "/admin/company-profiles" as const,
    query: {
      q: search || undefined,
      status: verificationStatus === "all" ? undefined : verificationStatus,
      companiesPage: verificationPage === 1 ? undefined : verificationPage,
      submissionsPage: page,
    },
  });

  return (
    <main className="company-review-page page-container">
      <AdminConsoleNav />
      <header className="company-review-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("eyebrow")}
        </p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      <form method="get" className="admin-list-filters company-review-filters">
        <label className="admin-list-search">
          <span>{copy("searchLabel")}</span>
          <input
            type="search"
            name="q"
            defaultValue={search}
            placeholder={copy("searchPlaceholder")}
            maxLength={80}
          />
        </label>
        <label>
          <span>{copy("verificationStatus")}</span>
          <select name="status" defaultValue={verificationStatus}>
            <option value="all">{copy("statusAll")}</option>
            <option value="pending">{copy("verificationPending")}</option>
            <option value="rejected">{copy("verificationRejected")}</option>
            <option value="verified">{copy("verificationVerified")}</option>
          </select>
        </label>
        <div className="admin-list-filter-actions">
          <button type="submit" className="button button-dark">
            {copy("searchButton")}
          </button>
          <Link className="button button-outline" href="/admin/company-profiles">
            {copy("resetFilters")}
          </Link>
        </div>
      </form>

      <section aria-labelledby="company-verification-title">
        <header className="company-review-verification-heading">
          <p className="eyebrow">
            <span className="eyebrow-rule" />
            {copy("verificationEyebrow")}
          </p>
          <h2 id="company-verification-title">{copy("verificationTitle")}</h2>
          <p>{copy("verificationDescription")}</p>
          <p className="admin-list-result-count">
            {copy("companyResultCount", { count: verificationCount })}
          </p>
        </header>

        {verifications.length === 0 ? (
          <section className="company-review-empty" role="status">
            <Building2 size={23} aria-hidden="true" />
            <h3>
              {search || verificationStatus !== "all"
                ? copy("noCompanyMatches")
                : copy("verificationEmptyTitle")}
            </h3>
            <p>{copy("verificationEmptyDescription")}</p>
          </section>
        ) : (
          <div className="company-review-list">
            {verifications.map((company) => (
              <article className="company-review-card" key={company.id}>
                <header>
                  <span data-status={company.verification_status}>
                    {verificationStatusLabel(company.verification_status)}
                  </span>
                  <time dateTime={company.created_at}>
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(company.created_at))}
                  </time>
                </header>
                <h3>{company.name}</h3>
                <p>{company.slug}</p>
                <dl>
                  {company.public_email ? (
                    <>
                      <dt>{copy("publicEmail")}</dt>
                      <dd>{company.public_email}</dd>
                    </>
                  ) : null}
                  {company.phone ? (
                    <>
                      <dt>{copy("phone")}</dt>
                      <dd>{company.phone}</dd>
                    </>
                  ) : null}
                  {company.website ? (
                    <>
                      <dt>{copy("website")}</dt>
                      <dd>
                        <a href={company.website} rel="noopener noreferrer" target="_blank">
                          {company.website}
                        </a>
                      </dd>
                    </>
                  ) : null}
                  {company.address || company.municipality ? (
                    <>
                      <dt>{copy("location")}</dt>
                      <dd>
                        {[company.address, company.municipality]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </>
                  ) : null}
                </dl>
                {company.verification_status !== "verified" ? (
                  <CompanyVerificationReviewForm companyId={company.id} />
                ) : null}
                <AiPreCheckButton
                  type="company"
                  data={{
                    id: company.id,
                    name: company.name,
                    slug: company.slug,
                    public_email: company.public_email,
                    phone: company.phone,
                    website: company.website,
                    address: company.address,
                    municipality: company.municipality,
                    verification_status: company.verification_status,
                  }}
                />
              </article>
            ))}
          </div>
        )}

        <nav className="admin-list-pagination" aria-label={copy("paginationLabel")}>
          <span>{copy("pageOf", { current: verificationPage, total: verificationPageCount })}</span>
          <div>
            {verificationPage > 1 ? (
              <Link className="button button-outline" href={companyPageHref(verificationPage - 1)}>
                {copy("previousPage")}
              </Link>
            ) : null}
            {verificationPage < verificationPageCount ? (
              <Link className="button button-outline" href={companyPageHref(verificationPage + 1)}>
                {copy("nextPage")}
              </Link>
            ) : null}
          </div>
        </nav>
      </section>

      <section
        className="company-review-owner-assignment"
        aria-labelledby="company-owner-assignment-title"
      >
        <header className="company-review-verification-heading">
          <p className="eyebrow">
            <span className="eyebrow-rule" />
            {copy("ownerAssignmentEyebrow")}
          </p>
          <h2 id="company-owner-assignment-title">
            {copy("ownerAssignmentTitle")}
          </h2>
          <p>{copy("ownerAssignmentDescription")}</p>
          <p className="admin-list-result-count">
            {copy("ownerAssignmentResultCount", {
              count: unassignedApplicationCompanyCount,
            })}
          </p>
        </header>
        {unassignedApplicationCompanies.length === 0 ? (
          <section className="company-review-empty" role="status">
            <Building2 size={23} aria-hidden="true" />
            <h3>{copy("ownerAssignmentEmptyTitle")}</h3>
            <p>{copy("ownerAssignmentEmptyDescription")}</p>
          </section>
        ) : (
          <div className="company-review-list">
            {unassignedApplicationCompanies.map((company) => (
              <article
                className="company-review-card"
                key={company.company_id}
              >
                <h3>{company.company_name}</h3>
                <p><code>{company.slug}</code></p>
                <p>
                  {copy("openApplicationCount", {
                    count: company.application_count,
                  })}
                </p>
                <CompanyOwnerAssignmentForm companyId={company.company_id} />
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="company-review-submissions" aria-labelledby="company-submissions-title">
        <header className="company-review-verification-heading">
          <p className="eyebrow">
            <span className="eyebrow-rule" />
            {copy("pending")}
          </p>
          <h2 id="company-submissions-title">{copy("title")}</h2>
          <p>{copy("submissionResultCount", { count: submissionCount })}</p>
        </header>
        {submissions.length === 0 ? (
          <section className="company-review-empty" role="status">
            <Building2 size={23} aria-hidden="true" />
            <h3>
              {search
                ? copy("noSubmissionMatches")
                : copy("emptyTitle")}
            </h3>
            <p>{copy("emptyDescription")}</p>
          </section>
        ) : (
          <div className="company-review-list">
            {submissions.map((submission) => (
              <article className="company-review-card" key={submission.id}>
                <header>
                  <span>{copy("pending")}</span>
                  <time dateTime={submission.created_at}>
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(submission.created_at))}
                  </time>
                </header>
                <h2>{submission.company_name}</h2>
                {submission.profile_description ? (
                  <p>{submission.profile_description}</p>
                ) : null}
                <dl>
                  {submission.categories.length ? (
                    <>
                      <dt>{copy("categories")}</dt>
                      <dd>{submission.categories.join(", ")}</dd>
                    </>
                  ) : null}
                  {submission.public_email ? (
                    <>
                      <dt>{copy("publicEmail")}</dt>
                      <dd>{submission.public_email}</dd>
                    </>
                  ) : null}
                  {submission.phone ? (
                    <>
                      <dt>{copy("phone")}</dt>
                      <dd>{submission.phone}</dd>
                    </>
                  ) : null}
                  {submission.website ? (
                    <>
                      <dt>{copy("website")}</dt>
                      <dd>
                        <a href={submission.website} rel="noopener noreferrer" target="_blank">
                          {submission.website}
                        </a>
                      </dd>
                    </>
                  ) : null}
                  {submission.address || submission.municipality ? (
                    <>
                      <dt>{copy("location")}</dt>
                      <dd>
                        {[submission.address, submission.municipality]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </>
                  ) : null}
                </dl>
                <CompanyProfileReviewForm submissionId={submission.id} />
                <AiPreCheckButton
                  type="company"
                  data={{
                    id: submission.id,
                    name: submission.company_name,
                    profile_description: submission.profile_description,
                    categories: submission.categories,
                    public_email: submission.public_email,
                    phone: submission.phone,
                    website: submission.website,
                    address: submission.address,
                    municipality: submission.municipality,
                  }}
                />
              </article>
            ))}
          </div>
        )}

        <nav className="admin-list-pagination" aria-label={copy("paginationLabel")}>
          <span>{copy("pageOf", { current: submissionPage, total: submissionPageCount })}</span>
          <div>
            {submissionPage > 1 ? (
              <Link className="button button-outline" href={submissionPageHref(submissionPage - 1)}>
                {copy("previousPage")}
              </Link>
            ) : null}
            {submissionPage < submissionPageCount ? (
              <Link className="button button-outline" href={submissionPageHref(submissionPage + 1)}>
                {copy("nextPage")}
              </Link>
            ) : null}
          </div>
        </nav>
      </section>

      <section className="company-deletion-section">
        <header className="company-deletion-heading">
          <p className="eyebrow">
            <span className="eyebrow-rule" />
            {copy("deletionEyebrow")}
          </p>
          <h2>{copy("deletionTitle")}</h2>
          <p>{copy("deletionDescription")}</p>
        </header>
        <div className="company-deletion-table">
          <table>
            <thead>
              <tr>
                <th>{copy("company")}</th>
                <th>{copy("slug")}</th>
                <th>{copy("verificationStatus")}</th>
                <th>{copy("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {verifications.map((company) => (
                <tr key={company.id}>
                  <td>{company.name}</td>
                  <td>{company.slug}</td>
                  <td>
                    <span data-status={company.verification_status}>
                      {verificationStatusLabel(company.verification_status)}
                    </span>
                  </td>
                  <td>
                    <DeleteCompanyButton
                      companyId={company.id}
                      companyName={company.name}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
