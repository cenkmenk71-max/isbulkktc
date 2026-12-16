import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { JobReviewForm } from "@/features/jobs/job-management-forms";
import { adminPublishApprovedJob } from "@/features/jobs/actions";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { AiPreCheckButton } from "@/features/admin/ai-pre-check-button";
import { getPendingJobsForReview } from "@/server/dal/jobs";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { cleanPublicJobText, splitPublicJobCopySections } from "@/features/jobs/presentation";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminJobsPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ afterCreatedAt?: string; afterId?: string; published?: string; publishError?: string }>;
};

export default async function AdminJobsPage({
  params,
  searchParams,
}: AdminJobsPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const [mfa, copy, listingCopy] = await Promise.all([
    getPlatformAdminMfaStatus(),
    getTranslations("JobManagement.admin"),
    getTranslations("JobManagement.employer"),
  ]);

  if (!mfa.aal2) {
    return (
      <main className="admin-job-review-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const { jobs, companyNames, creatorNames, companyVerificationStatuses, nextCursor } = await getPendingJobsForReview({
    afterCreatedAt: query.afterCreatedAt,
    afterId: query.afterId,
  });
  const supabase = await createSupabaseServerClient();
  const { data: approvedJobs, error: approvedJobsError } = await supabase
    .from("jobs")
    .select("id, title, slug, company_id, created_at")
    .eq("publication_source", "platform")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(100);
  if (approvedJobsError) throw new Error("Approved jobs could not be loaded.", { cause: approvedJobsError });
  const approvedCompanyIds = [...new Set((approvedJobs ?? []).map((job) => job.company_id))];
  const { data: approvedCompanies, error: approvedCompaniesError } = approvedCompanyIds.length
    ? await supabase.from("companies").select("id, name").in("id", approvedCompanyIds)
    : { data: [], error: null };
  if (approvedCompaniesError) throw new Error("Approved job companies could not be loaded.", { cause: approvedCompaniesError });
  const approvedCompanyNames = Object.fromEntries((approvedCompanies ?? []).map((company) => [company.id, company.name]));
  const adminCopy = {
    tr: { title: "Yayınlanmayı bekleyen onaylı ilanlar", button: "Manuel yayınla", published: "İlan başarıyla yayınlandı.", error: "İlan yayınlanamadı." },
    en: { title: "Approved jobs awaiting publication", button: "Publish manually", published: "The job was published.", error: "The job could not be published." },
    ru: { title: "Одобренные вакансии, ожидающие публикации", button: "Опубликовать вручную", published: "Вакансия опубликована.", error: "Не удалось опубликовать вакансию." },
    el: { title: "Εγκεκριμένες αγγελίες προς δημοσίευση", button: "Μη αυτόματη δημοσίευση", published: "Η αγγελία δημοσιεύτηκε.", error: "Η δημοσίευση απέτυχε." },
    fa: { title: "آگهی‌های تأییدشده در انتظار انتشار", button: "انتشار دستی", published: "آگهی منتشر شد.", error: "انتشار آگهی ناموفق بود." },
    de: { title: "Genehmigte Stellen zur Veröffentlichung", button: "Manuell veröffentlichen", published: "Die Stelle wurde veröffentlicht.", error: "Die Veröffentlichung ist fehlgeschlagen." },
    he: { title: "משרות מאושרות הממתינות לפרסום", button: "פרסום ידני", published: "המשרה פורסמה.", error: "פרסום המשרה נכשל." },
  }[locale];
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <main className="admin-job-review-page page-container">
      <AdminConsoleNav />
      <header className="admin-job-review-heading">
        <p className="eyebrow"><span className="eyebrow-rule" /><ShieldCheck size={15} aria-hidden="true" />{copy("pageCount")}: {jobs.length}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      {query.published === "1" ? <p role="status">{adminCopy.published}</p> : null}
      {query.publishError ? <p role="alert">{adminCopy.error}</p> : null}

      <section aria-labelledby="admin-approved-jobs-title">
        <h2 id="admin-approved-jobs-title">{adminCopy.title} ({approvedJobs?.length ?? 0})</h2>
        {approvedJobs?.length ? (
          <ol className="admin-job-review-list">
            {approvedJobs.map((job) => (
              <li key={job.id}>
                <article className="admin-job-review-card">
                  <header><div><p className="admin-job-review-company">{companyNames[job.company_id] ?? approvedCompanyNames[job.company_id] ?? job.company_id}</p><h3>{job.title}</h3><p>{job.slug}</p></div></header>
                  <form action={adminPublishApprovedJob}>
                    <input type="hidden" name="jobId" value={job.id} />
                    <button className="button button-dark" type="submit">{adminCopy.button}</button>
                  </form>
                </article>
              </li>
            ))}
          </ol>
        ) : <p>{locale === "tr" ? "Yayın bekleyen onaylı ilan yok." : "No approved jobs are awaiting publication."}</p>}
      </section>

      {jobs.length ? (
        <ol className="admin-job-review-list">
          {jobs.map((job) => {
            const summary = cleanPublicJobText(job.summary);
            const copySections = splitPublicJobCopySections(job.description);
            const responsibilities = [
              ...copySections.responsibilities,
              ...(cleanPublicJobText(job.responsibilities)?.split(/\n+|\s*•\s*/) ?? []),
            ].filter((line, index, lines) =>
              lines.findIndex((candidate) =>
                candidate.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr") ===
                line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr")
              ) === index
            );
            const requirements = [
              ...copySections.requirements,
              ...(cleanPublicJobText(job.requirements)?.split(/\n+|\s*•\s*/) ?? []),
            ].filter((line, index, lines) =>
              lines.findIndex((candidate) =>
                candidate.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr") ===
                line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr")
              ) === index
            );
            return (
            <li key={job.id}>
              <article className="admin-job-review-card">
                <header>
                  <div>
                    <p className="admin-job-review-company">{copy("company")}: {companyNames[job.company_id] ?? job.company_id}</p>
                    <h2>{job.title}</h2>
                    <p>{job.slug}</p>
                  </div>
                  <time dateTime={job.created_at}>{dateFormatter.format(new Date(job.created_at))}</time>
                </header>
                {summary ? <p className="admin-job-review-summary">{summary}</p> : null}
                <dl className="admin-job-review-details">
                  <div><dt>{copy("createdAt")}</dt><dd>{dateFormatter.format(new Date(job.created_at))}</dd></div>
                  <div>
                    <dt>{copy("creatorLabel")}</dt>
                    <dd>{job.created_by ? creatorNames[job.id] ?? copy("unknownCreator") : copy("unknownCreator")}</dd>
                  </div>
                  <div>
                    <dt>{copy("companyVerification")}</dt>
                    <dd>
                      {companyVerificationStatuses[job.id] === "verified"
                        ? copy("verified")
                        : companyVerificationStatuses[job.id] === "pending"
                          ? copy("verificationPending")
                          : companyVerificationStatuses[job.id] === "rejected"
                            ? copy("verificationRejected")
                            : companyVerificationStatuses[job.id] === "suspended"
                              ? copy("verificationSuspended")
                              : copy("verificationUnknown")}
                    </dd>
                  </div>
                  <div>
                    <dt>{copy("sourceLabel")}</dt>
                    <dd>{job.created_by ? copy("employerAccount") : copy("unknownSource")}</dd>
                  </div>
                </dl>
                <details className="admin-job-review-full-details">
                  <summary>{copy("viewDetails")}</summary>
                  <dl className="admin-job-review-details">
                    <div><dt>{listingCopy("jobType")}</dt><dd>{listingCopy(job.job_type as "full_time" | "part_time" | "contract" | "temporary" | "internship" | "freelance" | "unspecified")}</dd></div>
                    <div><dt>{listingCopy("workplaceMode")}</dt><dd>{listingCopy(job.workplace_mode as "on_site" | "hybrid" | "remote" | "unspecified")}</dd></div>
                    <div><dt>{listingCopy("district")}</dt><dd>{job.district ?? "—"}</dd></div>
                  </dl>
                  <h3>{listingCopy("descriptionLabel")}</h3>
                  {copySections.description ? <p>{copySections.description}</p> : null}
                  {responsibilities.length > 0 ? (
                    <>
                      <h3>{listingCopy("responsibilities")}</h3>
                      <ul>{responsibilities.map((line, index) => <li key={index}>{line}</li>)}</ul>
                    </>
                  ) : null}
                  {requirements.length > 0 ? (
                    <>
                      <h3>{listingCopy("requirements")}</h3>
                      <ul>{requirements.map((line, index) => <li key={index}>{line}</li>)}</ul>
                    </>
                  ) : null}
                </details>
                {job.moderation_note ? (
                  <aside className="admin-job-review-moderation-note" aria-label={copy("moderationNoteTitle")}>
                    <h3>{copy("moderationNoteTitle")}</h3>
                    <p>{job.moderation_note}</p>
                  </aside>
                ) : null}
                <JobReviewForm jobId={job.id} />
                <AiPreCheckButton
                  type="job"
                  data={{
                    id: job.id,
                    title: job.title,
                    slug: job.slug,
                    summary: summary ?? "",
                    description: copySections.description ?? "",
                    requirements: requirements.join("\n"),
                    responsibilities: responsibilities.join("\n"),
                    job_type: job.job_type,
                    workplace_mode: job.workplace_mode,
                    district: job.district,
                    company_id: job.company_id,
                  }}
                />
              </article>
            </li>
            );
          })}
        </ol>
      ) : (
        <p className="admin-job-review-empty" role="status">{copy("noPending")}</p>
      )}

      {nextCursor ? (
        <nav aria-label={copy("nextPage")} className="admin-job-review-pagination">
          <Link
            className="button button-outline"
            href={{ pathname: "/admin/jobs", query: { afterCreatedAt: nextCursor.createdAt, afterId: nextCursor.id } }}
          >
            {copy("nextPage")}
          </Link>
        </nav>
      ) : null}
    </main>
  );
}
