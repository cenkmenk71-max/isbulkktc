import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ShieldCheck, Search } from "lucide-react";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { adminPublishApprovedJob } from "@/features/jobs/actions";
import { AdminJobModerationClient } from "@/features/jobs/admin-job-moderation-client";
import {
  AdminApplicationDeliveryForm,
  type AdminApplicationDeliveryJob,
} from "@/features/jobs/admin-application-delivery-form";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getPendingJobsForReview } from "@/server/dal/jobs";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminJobsPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    afterCreatedAt?: string;
    afterId?: string;
    q?: string;
    published?: string;
    publishError?: string;
  }>;
};

export default async function AdminJobsPage({ params, searchParams }: AdminJobsPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const [mfa, copy] = await Promise.all([
    getPlatformAdminMfaStatus(),
    getTranslations("JobManagement.admin"),
  ]);

  if (!mfa.aal2) {
    return (
      <main className="admin-job-review-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const { jobs, companyNames, creatorNames, companyVerificationStatuses, nextCursor, totalCount } =
    await getPendingJobsForReview({
      afterCreatedAt: query.afterCreatedAt,
      afterId: query.afterId,
      query: query.q,
    });

  const supabase = await createSupabaseServerClient();
  const [
    { data: approvedJobs, error: approvedJobsError, count: approvedJobsCount },
    { data: adminCompanies, error: adminCompaniesError },
    { data: deliveryQueueData, error: deliveryQueueError },
  ] = await Promise.all([
    supabase.from("jobs")
       .select("id, title, slug, company_id, created_at, admin_application_delivery", { count: "exact" })
      .eq("publication_source", "platform")
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("companies")
      .select("id, name")
      .order("name", { ascending: true })
      .limit(500),
    supabase.rpc("admin_list_application_delivery_jobs", { _limit: 100 }),
  ]);
  if (approvedJobsError) throw new Error("Approved jobs could not be loaded.", { cause: approvedJobsError });
  if (adminCompaniesError) throw new Error("Admin company options could not be loaded.", { cause: adminCompaniesError });
  if (deliveryQueueError) throw new Error("Application delivery settings could not be loaded.", { cause: deliveryQueueError });
  const deliveryQueue = deliveryQueueData as unknown as {
    totalCount: number;
    items: AdminApplicationDeliveryJob[];
  } | null;
  if (
    !deliveryQueue ||
    !Number.isSafeInteger(deliveryQueue.totalCount) ||
    !Array.isArray(deliveryQueue.items) ||
    !deliveryQueue.items.every((item) =>
      typeof item.job_id === "string" &&
      typeof item.job_title === "string" &&
      typeof item.company_name === "string" &&
      (item.application_contact_email === null || typeof item.application_contact_email === "string") &&
      (item.application_whatsapp_phone === null || typeof item.application_whatsapp_phone === "string") &&
      (item.listing_contact_phone === null || typeof item.listing_contact_phone === "string") &&
      Number.isSafeInteger(item.application_count) &&
      Number.isSafeInteger(item.with_resume_count) &&
      Number.isSafeInteger(item.without_resume_count) &&
      Number.isSafeInteger(item.provider_accepted_count) &&
      Number.isSafeInteger(item.delivered_count) &&
      Number.isSafeInteger(item.whatsapp_provider_accepted_count) &&
      Number.isSafeInteger(item.whatsapp_pending_count) &&
      Number.isSafeInteger(item.whatsapp_delivered_count)
    )
  ) {
    throw new Error("Application delivery settings returned an invalid result.");
  }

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
  const approvedCompanyNameMap = { ...companyNames, ...approvedCompanyNames };

  return (
    <main className="admin-job-review-page page-container">
      <AdminConsoleNav />
      <header className="admin-job-review-heading">
        <p className="eyebrow"><span className="eyebrow-rule" /><ShieldCheck size={15} aria-hidden="true" />{copy("title")}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      <section className="admin-job-review-stats" aria-label={copy("queueSummary")}>
        <article className="admin-job-review-stat admin-job-review-stat-primary">
          <span>{copy("pendingCount")}</span><strong>{totalCount}</strong><small>{copy("pendingStatHint")}</small>
        </article>
        <article className="admin-job-review-stat">
          <span>{adminCopy.title}</span><strong>{approvedJobsCount ?? approvedJobs?.length ?? 0}</strong><small>{copy("approvedStatHint")}</small>
        </article>
      </section>

      {query.published === "1" ? <p className="admin-job-review-notice" role="status">{adminCopy.published}</p> : null}
      {query.publishError ? <p className="admin-job-review-notice" data-status="error" role="alert">{adminCopy.error}</p> : null}

      <section aria-labelledby="admin-approved-jobs-title" className="admin-job-review-approved">
        <div className="admin-job-review-section-heading">
          <div><p className="eyebrow">{copy("approvedEyebrow")}</p><h2 id="admin-approved-jobs-title">{adminCopy.title}</h2></div>
          <span className="admin-job-review-count">{approvedJobsCount ?? approvedJobs?.length ?? 0}</span>
        </div>
        {approvedJobs?.length ? (
          <ol className="admin-job-review-approved-list">
            {approvedJobs.map((job) => (
              <li key={job.id}>
                <article className="admin-job-review-approved-card">
                  <div>
                    <p className="admin-job-review-company">{approvedCompanyNameMap[job.company_id] ?? job.company_id}</p>
                    <h3>{job.title}</h3><p>{job.slug}</p>
                  </div>
                  <form action={adminPublishApprovedJob}>
                    <input name="jobId" type="hidden" value={job.id} />
                    <button
                      className="button button-dark"
                      disabled={!job.admin_application_delivery}
                      title={!job.admin_application_delivery
                        ? copy("deliveryMustBeConfiguredFirst")
                        : undefined}
                      type="submit"
                    >
                      {adminCopy.button}
                    </button>
                    {!job.admin_application_delivery ? (
                      <small className="admin-job-review-publish-hint">
                        {copy("deliveryMustBeConfiguredFirst")}
                      </small>
                    ) : null}
                  </form>
                </article>
              </li>
            ))}
          </ol>
        ) : <p className="admin-job-review-empty" role="status">{copy("noApprovedWaiting")}</p>}
      </section>

      <section
        aria-labelledby="admin-application-delivery-title"
        className="admin-application-delivery-queue"
      >
        <header className="admin-job-review-section-heading">
          <div>
            <p className="eyebrow">{copy("deliveryEyebrow")}</p>
            <h2 id="admin-application-delivery-title">{copy("deliveryTitle")}</h2>
            <p>{copy("deliveryDesc")}</p>
          </div>
          <span className="admin-job-review-count">{deliveryQueue.totalCount}</span>
        </header>
        {deliveryQueue.items.length > 0 ? (
          <div className="admin-application-delivery-list">
            {deliveryQueue.items.map((job) => (
              <AdminApplicationDeliveryForm job={job} key={job.job_id} />
            ))}
          </div>
        ) : (
          <p className="admin-job-review-empty" role="status">
            {copy("deliveryEmpty")}
          </p>
        )}
      </section>

      <section className="admin-job-review-queue" aria-labelledby="admin-pending-jobs-title">
        <div className="admin-job-review-section-heading">
          <div><p className="eyebrow">{copy("pendingEyebrow")}</p><h2 id="admin-pending-jobs-title">{copy("pendingCount")}</h2></div>
          <span className="admin-job-review-count">{totalCount}</span>
        </div>
        <form className="admin-job-review-search" method="get">
          <label htmlFor="admin-job-review-search-input">{copy("searchLabel")}</label>
          <div className="admin-job-review-search-control">
            <Search size={18} aria-hidden="true" />
            <input autoComplete="off" id="admin-job-review-search-input" maxLength={80}
              name="q" placeholder={copy("searchPlaceholder")} type="search" defaultValue={query.q ?? ""} />
            <button className="button button-dark" type="submit">{copy("searchButton")}</button>
            {query.q ? <Link className="admin-job-review-clear-search" href="/admin/jobs">{copy("clearSearch")}</Link> : null}
          </div>
        </form>
        <AdminJobModerationClient key={jobs.map((job) => job.id).join("|")}
          jobs={jobs} companies={adminCompanies ?? []} companyNames={companyNames}
          creatorNames={creatorNames} companyVerificationStatuses={companyVerificationStatuses} />
        {nextCursor ? (
          <nav aria-label={copy("nextPage")} className="admin-job-review-pagination">
            <Link className="button button-outline" href={{
              pathname: "/admin/jobs",
              query: {
                afterCreatedAt: nextCursor.createdAt,
                afterId: nextCursor.id,
                ...(query.q ? { q: query.q } : {}),
              },
            }}>{copy("nextPage")}</Link>
          </nav>
        ) : null}
      </section>
    </main>
  );
}
