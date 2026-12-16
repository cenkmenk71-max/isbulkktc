import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BriefcaseBusiness, Plus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { CompanyWorkspaceNav } from "@/components/company/company-workspace-nav";
import { PublishApprovedJobButton } from "@/features/jobs/job-management-forms";
import { getEmployerWorkspace } from "@/server/dal/companies";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { getCompanyJobsPage, getCompanyJobEntitlements } from "@/server/dal/jobs";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type EmployerJobsPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ company?: string; afterCreatedAt?: string; afterId?: string }>;
};

export default async function EmployerJobsPage({
  params,
  searchParams,
}: EmployerJobsPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  await requireAuthenticatedUser({ audience: "employer" });
  const [{ company }, copy] = await Promise.all([
    getEmployerWorkspace(query.company),
    getTranslations("JobManagement.employer"),
  ]);
  if (query.company && company.id !== query.company) notFound();
  const [jobPage, entitlements] = await Promise.all([
    getCompanyJobsPage(company.id, {
      afterCreatedAt: query.afterCreatedAt,
      afterId: query.afterId,
    }),
    getCompanyJobEntitlements(company.id),
  ]);
  const { jobs, nextCursor } = jobPage;
  const entitlement = entitlements[0] ?? null;
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
  });

  return (
    <main className="employer-jobs-page page-container">
      <CompanyWorkspaceNav
        companyId={company.id}
        activeSection="jobs"
        canReviewApplications={true}
      />
      <header className="employer-jobs-heading">
        <p className="eyebrow"><span className="eyebrow-rule" />{company.name}</p>
        <div className="employer-jobs-heading-row">
          <div>
            <h1>{copy("title")}</h1>
            <p>{copy("description")}</p>
          </div>
          <Link
            className="button button-dark"
            href={{ pathname: "/company/jobs/new", query: { company: company.id } }}
          >
            <Plus size={16} aria-hidden="true" />
            {copy("newJob")}
          </Link>
        </div>
        {jobs.length > 0 ? <p className="employer-jobs-capacity">{copy("pageCount")}: {jobs.length}</p> : null}
        {entitlement ? (
          <section className="employer-jobs-entitlement" aria-label={copy("packageEntitlementTitle")}>
            <div className="employer-jobs-entitlement-package">
              <p>{copy("packageEntitlementTitle")}</p>
              <strong>{entitlement.package_name}</strong>
              <span>{copy("jobDurationWithDays", { days: entitlement.job_duration_days })}</span>
            </div>
            <div className="employer-jobs-entitlement-capacity">
              <span>{copy("activeJobs")}</span>
              <strong>{entitlement.active_jobs} / {entitlement.max_active_jobs}</strong>
            </div>
          </section>
        ) : (
          <section className="employer-jobs-entitlement employer-jobs-entitlement--empty" aria-label={copy("packageEntitlementTitle")}>
            <p>{copy("packageUnavailable")}</p>
            <Link href="/packages">{copy("viewPackages")}</Link>
          </section>
        )}
      </header>

      {jobs.length > 0 ? (
        <ul className="employer-job-list">
          {jobs.map((job) => {
            const status = job.status;
            const editable = status === "draft" || status === "rejected";
            return (
              <li key={job.id}>
                <article className="employer-job-card">
                  <div className="employer-job-card-main">
                    <p className="employer-job-card-status" data-status={status}>
                      {copy(status as "draft" | "pending_review" | "approved" | "rejected" | "published" | "closed" | "expired")}
                    </p>
                    <h2>{job.title}</h2>
                    <p>{job.summary}</p>
                    <p className="employer-job-card-date">
                      {copy("createdAt")}: {dateFormatter.format(new Date(job.created_at))}
                    </p>
                    {status === "approved" ? <p role="status">{copy("approvedNote")}</p> : null}
                    {status === "rejected" ? <p role="status">{job.moderation_note || copy("rejectedNote")}</p> : null}
                    {status === "pending_review" ? <p role="status">{copy("pendingNote")}</p> : null}
                  </div>
                  {status === "approved" ? <PublishApprovedJobButton jobId={job.id} /> : null}
                  {editable ? (
                    <Link
                      className="button button-outline"
                      href={`/company/jobs/${job.id}/edit?company=${encodeURIComponent(company.id)}`}
                    >
                      {copy("editJob")}
                    </Link>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="employer-jobs-empty">
          <BriefcaseBusiness size={28} aria-hidden="true" />
          <p>{copy("noJobs")}</p>
          <Link className="button button-outline" href={{ pathname: "/company/jobs/new", query: { company: company.id } }}>
            {copy("newJob")}
          </Link>
        </div>
      )}
      {nextCursor ? (
        <nav aria-label={copy("nextPage")} className="admin-job-review-pagination">
          <Link
            className="button button-outline"
            href={{
              pathname: "/company/jobs",
              query: {
                company: company.id,
                afterCreatedAt: nextCursor.createdAt,
                afterId: nextCursor.id,
              },
            }}
          >
            {copy("nextPage")}
          </Link>
        </nav>
      ) : null}
    </main>
  );
}
