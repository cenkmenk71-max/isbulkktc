import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BriefcaseBusiness } from "lucide-react";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { updateEmployerProspect } from "@/features/companies/employer-prospect-actions";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type Prospect = {
  id: string;
  source_key: string;
  employer_name: string | null;
  publisher_name: string;
  role_titles: string[];
  location: string | null;
  source_contact_phone: string | null;
  source_contact_email: string | null;
  source_pages: number[];
  source_excerpt: string;
  source_reference: string;
  status: "new" | "researching" | "contacted" | "verified" | "converted" | "closed";
  internal_note: string | null;
  created_at: string;
  updated_at: string;
};

type AdminProspectRpc = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ updated?: string }>;
};

const STATUSES = ["new", "researching", "contacted", "verified", "converted", "closed"] as const;

export default async function EmployerProspectsPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const [mfa, copy] = await Promise.all([
    getPlatformAdminMfaStatus(),
    getTranslations("EmployerProspects"),
  ]);

  if (!mfa.aal2) {
    return (
      <main className="page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const supabase = await createSupabaseServerClient();
  const adminRpc = supabase as unknown as AdminProspectRpc;
  const { data, error } = await adminRpc.rpc("admin_list_employer_prospects", {});
  if (error) {
    console.error("Employer prospect queue could not be loaded.", { code: error.code });
    throw new Error("Employer prospect queue could not be loaded.");
  }
  const prospects = Array.isArray(data) ? (data as Prospect[]) : [];
  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <main className="page-container employer-prospects-page">
      <AdminConsoleNav />
      <header className="admin-job-review-heading">
        <p className="eyebrow"><span className="eyebrow-rule" />{copy("eyebrow")}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      {query.updated === "1" ? <p role="status">{copy("updated")}</p> : null}

      <section aria-label={copy("queueLabel")}>
        <p>{copy("totalCount", { count: prospects.length })}</p>
        {prospects.length === 0 ? (
          <p role="status">{copy("empty")}</p>
        ) : (
          <ol className="admin-job-review-list">
            {prospects.map((prospect) => (
              <li key={prospect.id}>
                <article className="admin-job-review-card">
                  <header>
                    <div>
                      <p className="admin-job-review-company">{copy("publisher")}: {prospect.publisher_name}</p>
                      <h2>{prospect.employer_name ?? copy("confidentialEmployer")}</h2>
                      <p>{copy("sourcePages", { pages: prospect.source_pages.join(", ") })}</p>
                    </div>
                    <time dateTime={prospect.created_at}>{dateFormatter.format(new Date(prospect.created_at))}</time>
                  </header>

                  <dl className="admin-job-review-details">
                    <div><dt>{copy("roles")}</dt><dd>{prospect.role_titles.join(", ") || "—"}</dd></div>
                    <div><dt>{copy("location")}</dt><dd>{prospect.location ?? "—"}</dd></div>
                    <div><dt>{copy("phone")}</dt><dd>{prospect.source_contact_phone ?? copy("notProvided")}</dd></div>
                    <div><dt>{copy("email")}</dt><dd>{prospect.source_contact_email ?? copy("notProvided")}</dd></div>
                    <div><dt>{copy("status")}</dt><dd>{copy(`statuses.${prospect.status}`)}</dd></div>
                  </dl>

                  <details>
                    <summary>{copy("sourceDetails")}</summary>
                    <p>{prospect.source_excerpt}</p>
                    <p>{copy("sourceDocument")}: {prospect.source_reference}</p>
                  </details>

                  <form action={updateEmployerProspect} className="employer-prospect-update-form">
                    <input type="hidden" name="prospectId" value={prospect.id} />
                    <label>
                      {copy("status")}
                      <select name="status" defaultValue={prospect.status}>
                        {STATUSES.map((status) => (
                          <option key={status} value={status}>{copy(`statuses.${status}`)}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {copy("internalNote")}
                      <textarea name="internalNote" maxLength={2000} defaultValue={prospect.internal_note ?? ""} rows={3} />
                    </label>
                    <button className="button button-primary" type="submit">{copy("save")}</button>
                  </form>
                </article>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
