import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { setAdminAccountWorkspace } from "@/features/admin/account-workspace-actions";
import { getAdminAccountDirectory } from "@/server/dal/admin-account-directory";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminAccountDirectoryPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string | string[]; page?: string | string[]; updated?: string | string[]; error?: string | string[] }>;
};

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function parsePage(value: string | string[] | undefined): number {
  const parsed = Number.parseInt(firstValue(value), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 100_000) : 1;
}

export default async function AdminAccountDirectoryPage({
  params,
  searchParams,
}: AdminAccountDirectoryPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((supportedLocale) => supportedLocale === requestedLocale);
  if (!locale) notFound();

  setRequestLocale(locale);
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return (
      <main className="admin-account-directory-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const [directory, copy] = await Promise.all([
    getAdminAccountDirectory({
      search: firstValue(query.q),
      page: parsePage(query.page),
    }),
    getTranslations("AdminAccountDirectory"),
  ]);

  const classificationLabel = {
    candidate: copy("classificationCandidate"),
    employer: copy("classificationEmployer"),
    both: copy("classificationBoth"),
    unclassified: copy("classificationUnclassified"),
  } as const;

  const pageHref = (page: number) => ({
    pathname: "/admin/accounts" as const,
    query: {
      q: directory.search || undefined,
      page: page === 1 ? undefined : page,
    },
  });

  return (
    <main className="admin-account-directory-page page-container">
      <AdminConsoleNav />
      <header className="admin-account-directory-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("eyebrow")}
        </p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
        <p className="admin-list-result-count">
          {copy("resultCount", { count: directory.totalCount })}
        </p>
      </header>

      {firstValue(query.updated) === "1" ? (
        <p className="admin-account-directory-notice" role="status">{copy("updateSuccess")}</p>
      ) : null}
      {firstValue(query.error) === "update" ? (
        <p className="admin-account-directory-notice admin-account-directory-notice--error" role="alert">{copy("updateError")}</p>
      ) : null}

      {!directory.workspacesTableAvailable ? (
        <p className="admin-account-directory-notice" role="status">{copy("workspaceControlsUnavailable")}</p>
      ) : null}

      <form method="get" className="admin-list-filters admin-account-directory-filters">
        <label className="admin-list-search">
          <span>{copy("searchLabel")}</span>
          <input
            type="search"
            name="q"
            defaultValue={directory.search}
            placeholder={copy("searchPlaceholder")}
            maxLength={80}
          />
        </label>
        <div className="admin-list-filter-actions">
          <button type="submit" className="button button-dark">
            {copy("searchButton")}
          </button>
          <Link className="button button-outline" href="/admin/accounts">
            {copy("resetFilters")}
          </Link>
        </div>
      </form>

      {directory.entries.length === 0 ? (
        <section className="company-review-empty" role="status">
          <h2>{copy("emptyTitle")}</h2>
          <p>{copy("emptyDescription")}</p>
        </section>
      ) : (
        <div className="admin-payments-table-container">
          <table className="admin-payments-table admin-account-directory-table">
            <thead>
              <tr>
                <th scope="col">{copy("user")}</th>
                <th scope="col">{copy("classification")}</th>
                <th scope="col">{copy("candidateWorkspace")}</th>
                <th scope="col">{copy("employerWorkspace")}</th>
                <th scope="col">{copy("selectedWorkspace")}</th>
                <th scope="col">{copy("status")}</th>
                <th scope="col">{copy("createdAt")}</th>
              </tr>
            </thead>
            <tbody>
              {directory.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <div className="payment-company">
                      <strong>{entry.displayName}</strong>
                      <span className="payment-slug">
                        {entry.email ?? copy("emailUnavailable")}
                      </span>
                      <span className="payment-code">{entry.id}</span>
                    </div>
                  </td>
                  <td>
                    <span className="admin-count" data-classification={entry.classification}>
                      {classificationLabel[entry.classification]}
                    </span>
                  </td>
                  <td>
                    <div className="admin-account-workspace-controls">
                      <span>
                        {entry.activeAccountTypes.includes("candidate")
                          ? copy("workspaceActive")
                          : entry.suspendedAccountTypes.includes("candidate")
                            ? copy("workspaceSuspended")
                            : copy("workspaceMissing")}
                      </span>
                      {entry.hasCandidateProfile ? <small>{copy("candidateProfilePresent")}</small> : null}
                      {directory.workspacesTableAvailable && entry.status === "active" ? (
                        <form action={setAdminAccountWorkspace}>
                          <input type="hidden" name="userId" value={entry.id} />
                          <input type="hidden" name="accountType" value="candidate" />
                          <input
                            type="hidden"
                            name="enabled"
                            value={entry.activeAccountTypes.includes("candidate") ? "false" : "true"}
                          />
                          <button className="button button-outline" type="submit">
                            {entry.activeAccountTypes.includes("candidate")
                              ? copy("suspendCandidate")
                              : copy("activateCandidate")}
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <div className="admin-account-workspace-controls">
                      <span>
                        {entry.activeAccountTypes.includes("employer")
                          ? copy("workspaceActive")
                          : entry.suspendedAccountTypes.includes("employer")
                            ? copy("workspaceSuspended")
                            : copy("workspaceMissing")}
                      </span>
                      {entry.activeCompanies.length > 0 ? (
                        <div className="admin-account-company-list">
                          {entry.activeCompanies.map((company) => (
                            <span key={company.id}>{company.name}</span>
                          ))}
                        </div>
                      ) : (
                        <small>{copy("noMembership")}</small>
                      )}
                      {entry.inactiveMembershipCount > 0 ? (
                        <small>
                          {copy("inactiveMembership")}: {entry.inactiveMembershipCount}
                        </small>
                      ) : null}
                      {directory.workspacesTableAvailable && entry.status === "active" ? (
                        <form action={setAdminAccountWorkspace}>
                          <input type="hidden" name="userId" value={entry.id} />
                          <input type="hidden" name="accountType" value="employer" />
                          <input
                            type="hidden"
                            name="enabled"
                            value={entry.activeAccountTypes.includes("employer") ? "false" : "true"}
                          />
                          <button className="button button-outline" type="submit">
                            {entry.activeAccountTypes.includes("employer")
                              ? copy("suspendEmployer")
                              : copy("activateEmployer")}
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    {entry.accountAudience === "candidate"
                      ? copy("audienceCandidate")
                      : entry.accountAudience === "employer"
                        ? copy("audienceEmployer")
                        : copy("audienceUnknown")}
                  </td>
                  <td>
                    {entry.status === "active"
                      ? copy("statusActive")
                      : entry.status === "suspended"
                        ? copy("statusSuspended")
                        : entry.status === "closed"
                          ? copy("statusClosed")
                          : copy("statusUnknown")}
                  </td>
                  <td>
                    <time dateTime={entry.createdAt}>
                      {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                        new Date(entry.createdAt),
                      )}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav
        className="admin-list-pagination"
        aria-label={copy("pageOf", {
          current: directory.page,
          total: directory.pageCount,
        })}
      >
        <span>
          {copy("pageOf", { current: directory.page, total: directory.pageCount })}
        </span>
        <div>
          {directory.page > 1 ? (
            <Link className="button button-outline" href={pageHref(directory.page - 1)}>
              {copy("previousPage")}
            </Link>
          ) : null}
          {directory.page < directory.pageCount ? (
            <Link className="button button-outline" href={pageHref(directory.page + 1)}>
              {copy("nextPage")}
            </Link>
          ) : null}
        </div>
      </nav>
    </main>
  );
}
