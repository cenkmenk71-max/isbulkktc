import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import {
  getAdminAccountTypeDirectory,
  type AccountTypeDirectoryFilter,
} from "@/server/dal/account-types";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing, type AppLocale } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { Search } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    q?: string | string[];
    filter?: string | string[];
    page?: string | string[];
  }>;
};

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function parsePage(value: string | string[] | undefined): number {
  const page = Number.parseInt(first(value), 10);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100_000) : 1;
}

function resolveFilter(value: string): AccountTypeDirectoryFilter {
  return value === "candidate_only" ||
    value === "employer_only" ||
    value === "both" ||
    value === "unclassified"
    ? value
    : "all";
}

function classificationKey(value: AccountTypeDirectoryFilter): string {
  return value === "candidate_only"
    ? "candidateOnly"
    : value === "employer_only"
      ? "employerOnly"
      : value === "both"
        ? "both"
        : value === "unclassified"
          ? "unclassified"
          : "all";
}

export default async function AdminAccountTypesPage({ params, searchParams }: PageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((value) => value === requestedLocale) as AppLocale | undefined;
  if (!locale) notFound();
  setRequestLocale(locale);

  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return (
      <main className="admin-account-directory page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const search = first(query.q).trim().slice(0, 80);
  const filter = resolveFilter(first(query.filter));
  const page = parsePage(query.page);
  const pageSize = 50;
  const [copy, directory] = await Promise.all([
    getTranslations("AccountDirectory"),
    getAdminAccountTypeDirectory({
      search,
      filter,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
  ]);
  const pageCount = Math.max(1, Math.ceil(directory.total_count / pageSize));
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(value));
  const pageHref = (nextPage: number) => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (filter !== "all") params.set("filter", filter);
    if (nextPage > 1) params.set("page", String(nextPage));
    const queryString = params.toString();
    return queryString ? \`/admin/account-types?\${queryString}\` : "/admin/account-types";
  };

  return (
    <main className="admin-account-directory page-container">
      <AdminConsoleNav />
      <header className="admin-account-directory-heading">
        <p className="eyebrow"><span className="eyebrow-rule" />{copy("eyebrow")}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      <section className="admin-account-directory-summary" aria-label={copy("summaryLabel")}>
        <article><span>{copy("candidateOnly")}</span><strong>{directory.summary.candidate_only}</strong></article>
        <article><span>{copy("employerOnly")}</span><strong>{directory.summary.employer_only}</strong></article>
        <article><span>{copy("both")}</span><strong>{directory.summary.both}</strong></article>
        <article><span>{copy("unclassified")}</span><strong>{directory.summary.unclassified}</strong></article>
        <article><span>{copy("total")}</span><strong>{directory.summary.total}</strong></article>
      </section>

      <form className="admin-account-directory-filters" method="get">
        <label>
          <span>{copy("searchLabel")}</span>
          <div className="admin-account-directory-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              name="q"
              maxLength={80}
              defaultValue={search}
              placeholder={copy("searchPlaceholder")}
            />
          </div>
        </label>
        <label>
          <span>{copy("filterLabel")}</span>
          <select name="filter" defaultValue={filter}>
            <option value="all">{copy("all")}</option>
            <option value="candidate_only">{copy("candidateOnly")}</option>
            <option value="employer_only">{copy("employerOnly")}</option>
            <option value="both">{copy("both")}</option>
            <option value="unclassified">{copy("unclassified")}</option>
          </select>
        </label>
        <button className="button button-primary" type="submit">{copy("apply")}</button>
      </form>

      <section className="admin-account-directory-table-wrap" aria-label={copy("tableLabel")}>
        {directory.items.length ? (
          <table className="admin-account-directory-table">
            <thead>
              <tr>
                <th scope="col">{copy("userColumn")}</th>
                <th scope="col">{copy("classificationColumn")}</th>
                <th scope="col">{copy("evidenceColumn")}</th>
                <th scope="col">{copy("activityColumn")}</th>
                <th scope="col">{copy("statusColumn")}</th>
                <th scope="col">{copy("registeredColumn")}</th>
              </tr>
            </thead>
            <tbody>
              {directory.items.map((item) => (
                <tr key={item.user_id}>
                  <td>
                    <strong>{item.display_name}</strong>
                    <span>{item.email ?? copy("noEmail")}</span>
                    <small>{item.user_id}</small>
                    <small>{item.email_confirmed ? copy("emailVerified") : copy("emailUnverified")}</small>
                  </td>
                  <td>
                    <span className={\`admin-account-classification admin-account-classification--\${item.classification}\`}>
                      {copy(classificationKey(item.classification as AccountTypeDirectoryFilter) as never)}
                    </span>
                    {item.account_types.length ? (
                      <small>{item.account_types.map((type) => copy(type)).join(" · ")}</small>
                    ) : null}
                  </td>
                  <td>
                    {item.registration_evidence.map((evidence) => (
                      <span className="admin-account-evidence" key={\`\${evidence.account_type}-\${evidence.source}\`}>
                        {copy(evidence.source as never)}
                      </span>
                    ))}
                    {item.has_candidate_profile ? <small>{copy("candidateProfileExists")}</small> : null}
                  </td>
                  <td>
                    <strong>{item.active_company_memberships}</strong>
                    <small>{copy("activeMemberships")}</small>
                    <strong>{item.active_owned_companies}</strong>
                    <small>{copy("activeOwnedCompanies")}</small>
                  </td>
                  <td>{copy(item.account_status as never)}</td>
                  <td>{formatDate(item.registered_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="admin-account-directory-empty" role="status">{copy("empty")}</p>
        )}
      </section>

      <footer className="admin-account-directory-pagination">
        <p>{copy("showing", { count: directory.items.length, total: directory.total_count, page, pages: pageCount })}</p>
        <div>
          {page > 1 ? <a className="button button-outline" href={pageHref(page - 1)}>{copy("previous")}</a> : null}
          {page < pageCount ? <a className="button button-outline" href={pageHref(page + 1)}>{copy("next")}</a> : null}
        </div>
      </footer>
    </main>
  );
}
