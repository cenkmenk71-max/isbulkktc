import { Building2, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PendingActionSubmitButton } from "@/components/forms/pending-action-submit-button";
import { signOut } from "@/features/identity/actions";
import { noIndexMetadata } from "@/lib/seo";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

export default async function WorkspacesPage() {
  const user = await requireAuthenticatedUser();
  const supabase = await createSupabaseServerClient();
  const [
    { count: candidateCount, error: candidateError },
    { data: employerMembership, error: employerError },
    copy,
  ] = await Promise.all([
    supabase
      .from("candidate_profiles")
      .select("user_id", { count: "exact", head: true })
      .eq("user_id", user.id),
    supabase
      .from("company_members")
      .select("company_id")
      .eq("user_id", user.id)
      .eq("membership_role", "owner")
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
    getTranslations("WorkspaceShell"),
  ]);

  if (candidateError) {
    throw new Error("Candidate workspace availability could not be verified.", {
      cause: candidateError,
    });
  }
  if (employerError) {
    throw new Error("Employer workspace availability could not be verified.", {
      cause: employerError,
    });
  }

  const hasCandidateProfile = (candidateCount ?? 0) > 0;
  const hasEmployerMembership = employerMembership !== null;

  return (
    <main className="workspace-hub page-container">
      <header className="workspace-hub-topbar">
        <Link href="/" aria-label="İşBul KKTC">
          <Logo tone="light" />
        </Link>
        <div className="workspace-hub-account">
          <span>{user.displayName}</span>
          <form action={signOut}>
            <PendingActionSubmitButton className="button button-outline">
              {copy("signOut")}
            </PendingActionSubmitButton>
          </form>
        </div>
      </header>

      <header className="workspace-hub-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("centerEyebrow")}
        </p>
        <h1>{copy("centerTitle")}</h1>
        <p>{copy("centerDescription")}</p>
      </header>

      <section className="workspace-hub-grid" aria-label={copy("workspaceNavigation")}>
        <article className="workspace-hub-card" data-workspace="candidate">
          <span className="workspace-hub-card-icon" aria-hidden="true">
            <UserRound size={25} />
          </span>
          <h2>{copy("candidateTitle")}</h2>
          <p>{copy("candidateCardDescription")}</p>
          <span className="workspace-hub-status">
            {hasCandidateProfile
              ? copy("candidateStatusReady")
              : copy("candidateStatusSetup")}
          </span>
          <Link href="/profile/dashboard">{copy("openCandidate")}</Link>
        </article>

        <article className="workspace-hub-card" data-workspace="employer">
          <span className="workspace-hub-card-icon" aria-hidden="true">
            <Building2 size={25} />
          </span>
          <h2>{copy("employerTitle")}</h2>
          <p>{copy("employerCardDescription")}</p>
          <span className="workspace-hub-status">
            {hasEmployerMembership
              ? copy("employerStatusReady")
              : copy("employerStatusSetup")}
          </span>
          <Link href={hasEmployerMembership ? "/company/dashboard" : "/company/new"}>
            {hasEmployerMembership
              ? copy("openEmployer")
              : copy("startEmployer")}
          </Link>
        </article>
      </section>
    </main>
  );
}
