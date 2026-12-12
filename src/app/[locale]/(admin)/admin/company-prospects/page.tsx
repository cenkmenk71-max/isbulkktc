import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { updateCompanyProspect } from "@/features/admin/company-prospect-actions";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type PageProps = { params: Promise<{ locale: string }> };
type Prospect = {
  id: string;
  company_name: string;
  record_type: "employer" | "recruitment_channel";
  branch_name: string | null;
  location: string | null;
  positions: string[];
  contact_phone_source: string | null;
  contact_email_source: string | null;
  contact_phone_verified: string | null;
  contact_email_verified: string | null;
  source_document: string;
  source_pages: number[];
  source_notes: string | null;
  status: "new" | "researching" | "contacted" | "qualified" | "converted" | "not_interested" | "archived";
  internal_notes: string | null;
  created_at: string;
};

const STATUSES = ["new", "researching", "contacted", "qualified", "converted", "not_interested", "archived"] as const;

export default async function AdminCompanyProspectsPage({ params }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const mfa = await getPlatformAdminMfaStatus();
  const copy = await getTranslations("AdminCompanyProspects");
  if (!mfa.aal2) {
    return <main className="page-container"><AdminConsoleNav /><AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} /></main>;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("company_prospects")
    .select("id, company_name, record_type, branch_name, location, positions, contact_phone_source, contact_email_source, contact_phone_verified, contact_email_verified, source_document, source_pages, source_notes, status, internal_notes, created_at")
    .order("created_at", { ascending: false });

  const prospects = (data ?? []) as Prospect[];
  const counts = prospects.reduce<Record<string, number>>((result, prospect) => {
    result[prospect.status] = (result[prospect.status] ?? 0) + 1;
    return result;
  }, {});

  return (
    <main className="page-container admin-prospects-page">
      <AdminConsoleNav />
      <header className="admin-packages-heading">
        <p className="eyebrow"><span className="eyebrow-rule" />{copy("eyebrow")}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      {error ? (
        <section className="company-review-empty" role="alert">
          <h2>{copy("loadErrorTitle")}</h2>
          <p>{copy("loadErrorDescription")}</p>
        </section>
      ) : (
        <>
          <section aria-label={copy("summary")} className="admin-prospects-summary">
            <p><strong>{prospects.length}</strong> {copy("total")}</p>
            {STATUSES.map((status) => (
              <p key={status}><strong>{counts[status] ?? 0}</strong> {copy(`statuses.${status}`)}</p>
            ))}
          </section>

          {prospects.length === 0 ? (
            <section className="company-review-empty" role="status"><p>{copy("empty")}</p></section>
          ) : (
            <div className="company-review-list">
              {prospects.map((prospect) => (
                <article className="company-review-card" key={prospect.id}>
                  <header>
                    <span data-status={prospect.status}>{copy(`statuses.${prospect.status}`)}</span>
                    <time dateTime={prospect.created_at}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(prospect.created_at))}</time>
                  </header>
                  <h2>{prospect.company_name}</h2>
                  <p>{copy(prospect.record_type === "recruitment_channel" ? "recordTypes.recruitmentChannel" : "recordTypes.employer")}</p>
                  {prospect.branch_name ? <p>{prospect.branch_name}</p> : null}
                  {prospect.location ? <p>{prospect.location}</p> : null}
                  <dl>
                    <dt>{copy("positions")}</dt>
                    <dd>{prospect.positions.length ? prospect.positions.join(", ") : copy("notProvided")}</dd>
                    <dt>{copy("sourcePhone")}</dt>
                    <dd>{prospect.contact_phone_source ?? copy("notProvided")}</dd>
                    <dt>{copy("sourceEmail")}</dt>
                    <dd>{prospect.contact_email_source ?? copy("notProvided")}</dd>
                    <dt>{copy("verifiedPhone")}</dt>
                    <dd>{prospect.contact_phone_verified ?? copy("notProvided")}</dd>
                    <dt>{copy("verifiedEmail")}</dt>
                    <dd>{prospect.contact_email_verified ?? copy("notProvided")}</dd>
                    <dt>{copy("source")}</dt>
                    <dd>{prospect.source_document} · {copy("pages")} {prospect.source_pages.join(", ")}</dd>
                  </dl>
                  {prospect.source_notes ? <p>{prospect.source_notes}</p> : null}
                  <form action={updateCompanyProspect} className="company-review-form">
                    <input type="hidden" name="id" value={prospect.id} />
                    <label>{copy("verifiedPhone")}<input name="verifiedPhone" type="tel" defaultValue={prospect.contact_phone_verified ?? ""} maxLength={80} /></label>
                    <label>{copy("verifiedEmail")}<input name="verifiedEmail" type="email" defaultValue={prospect.contact_email_verified ?? ""} maxLength={254} /></label>
                    <label>
                      {copy("status")}
                      <select name="status" defaultValue={prospect.status}>
                        {STATUSES.map((status) => <option key={status} value={status}>{copy(`statuses.${status}`)}</option>)}
                      </select>
                    </label>
                    <label>
                      {copy("internalNotes")}
                      <textarea name="internalNotes" defaultValue={prospect.internal_notes ?? ""} maxLength={2000} rows={3} />
                    </label>
                    <button className="button button-dark" type="submit">{copy("save")}</button>
                  </form>
                </article>
              ))}
            </div>
          )}
        </>
      )}
      <p className="admin-prospects-notice">{copy("privacyNotice")}</p>
    </main>
  );
}
