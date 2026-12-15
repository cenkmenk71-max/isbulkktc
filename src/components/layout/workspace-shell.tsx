import type { ReactNode } from "react";
import { ChevronDown, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PendingActionSubmitButton } from "@/components/forms/pending-action-submit-button";
import { signOut } from "@/features/identity/actions";
import { WorkspaceShellNav } from "@/components/layout/workspace-shell-nav";
import type { AccountAudience } from "@/features/identity/schemas";

export async function WorkspaceShell({
  audience,
  displayName,
  children,
}: {
  audience: AccountAudience;
  displayName: string;
  children: ReactNode;
}) {
  const copy = await getTranslations("WorkspaceShell");
  const isCandidate = audience === "candidate";
  const homeHref = isCandidate ? "/profile/dashboard" : "/company/dashboard";
  const items = isCandidate
    ? [
        { href: "/profile/dashboard", label: copy("candidateDashboard") },
        { href: "/profile/cvs", label: copy("candidateCvs") },
        { href: "/jobs", label: copy("publicJobs") },
      ]
    : [
        { href: "/company/dashboard", label: copy("employerDashboard") },
        { href: "/company/jobs", label: copy("employerJobs") },
        { href: "/company/talent-pool", label: copy("talentPool") },
      ];

  return (
    <div className={`workspace-shell workspace-shell--${audience}`} data-workspace={audience}>
      <a className="skip-link workspace-skip-link" href="#main">
        {copy("skipToWorkspace")}
      </a>
      <header className="workspace-shell-header">
        <div className="workspace-shell-header-inner">
          <Link
            className="workspace-shell-brand"
            href={homeHref}
            aria-label={copy(isCandidate ? "candidateTitle" : "employerTitle")}
          >
            <Logo tone="dark" />
          </Link>

          <div className="workspace-shell-role">
            <span className="workspace-shell-role-mark" aria-hidden="true" />
            <strong>{copy(isCandidate ? "candidateTitle" : "employerTitle")}</strong>
          </div>

          <WorkspaceShellNav items={items} label={copy("workspaceNavigation")} />

          <details className="workspace-shell-account">
            <summary aria-label={copy("accountMenu")}>
              <UserRound size={17} aria-hidden="true" />
              <span>{displayName}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div className="workspace-shell-account-menu">
              <p>{displayName}</p>
              <Link href="/workspaces">{copy("workspaceCenter")}</Link>
              <form action={signOut}>
                <PendingActionSubmitButton className="button button-outline">
                  {copy("signOut")}
                </PendingActionSubmitButton>
              </form>
            </div>
          </details>
        </div>
      </header>
      <div className="workspace-shell-content">{children}</div>
    </div>
  );
}
