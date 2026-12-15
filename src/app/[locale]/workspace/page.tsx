import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, Building2, CheckCircle2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { getMyAccountTypeEvidence } from "@/server/dal/account-types";
import { hasActiveCompanyOwnership } from "@/server/dal/companies";
import { activateWorkspaceAction } from "@/features/identity/workspace-actions";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type WorkspacePageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

export default async function WorkspacePage({ params, searchParams }: WorkspacePageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const user = await requireAuthenticatedUser();
  const [copy, evidence, hasOwnedCompany] = await Promise.all([
    getTranslations("Workspace"),
    getMyAccountTypeEvidence(),
    hasActiveCompanyOwnership(user.id),
  ]);
  const accountTypes = new Set(evidence.map((item) => item.account_type));
  const hasCandidate = accountTypes.has("candidate");
  const hasEmployer = accountTypes.has("employer");
  const showError = query.error === "activation" || query.error === "invalid";

  return (
    <main className="workspace-page page-container">
      <header className="workspace-page-heading">
        <p className="eyebrow"><span className="eyebrow-rule" />{copy("eyebrow")}</p>
        <h1>{copy("title", { name: user.displayName })}</h1>
        <p>{copy("description")}</p>
      </header>

      {showError ? (
        <p className="workspace-feedback" role="alert">{copy("activationError")}</p>
      ) : null}

      <section className="workspace-grid" aria-label={copy("choicesLabel")}>
        <article className="workspace-card" data-active={hasCandidate}>
          <div className="workspace-card-icon"><BriefcaseBusiness size={22} aria-hidden="true" /></div>
          <div className="workspace-card-content">
            <p className="workspace-card-status">
              {hasCandidate ? <CheckCircle2 size={15} aria-hidden="true" /> : null}
              {copy(hasCandidate ? "active" : "notAdded")}
            </p>
            <h2>{copy("candidateTitle")}</h2>
            <p>{copy("candidateDescription")}</p>
          </div>
          {hasCandidate ? (
            <Link className="button button-primary" href="/profile/dashboard">
              {copy("openCandidate")} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <form action={activateWorkspaceAction}>
              <input type="hidden" name="accountType" value="candidate" />
              <button className="button button-primary" type="submit">
                {copy("addCandidate")} <ArrowRight size={16} aria-hidden="true" />
              </button>
            </form>
          )}
        </article>

        <article className="workspace-card" data-active={hasEmployer}>
          <div className="workspace-card-icon"><Building2 size={22} aria-hidden="true" /></div>
          <div className="workspace-card-content">
            <p className="workspace-card-status">
              {hasEmployer ? <CheckCircle2 size={15} aria-hidden="true" /> : null}
              {copy(hasEmployer ? "active" : "notAdded")}
            </p>
            <h2>{copy("employerTitle")}</h2>
            <p>{copy("employerDescription")}</p>
          </div>
          {hasEmployer ? (
            <Link className="button button-primary" href={hasOwnedCompany ? "/company/dashboard" : "/company/new"}>
              {copy("openEmployer")} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <form action={activateWorkspaceAction}>
              <input type="hidden" name="accountType" value="employer" />
              <button className="button button-primary" type="submit">
                {copy("addEmployer")} <ArrowRight size={16} aria-hidden="true" />
              </button>
            </form>
          )}
        </article>
      </section>
      <p className="workspace-privacy-note">{copy("privacyNote")}</p>
    </main>
  );
}
