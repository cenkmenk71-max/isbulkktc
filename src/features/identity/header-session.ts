/** 
 * Session state the global header renders, plus the pure routing rule behind it.
 *
 * The header lives in the shared locale layout, and several public routes
 * (`/about`, `/blog`, `/packages`, …) are statically prerendered. Reading the
 * session in the layout itself would call `cookies()` and turn every one of
 * those routes dynamic, so the header asks a server action instead and hydrates
 * client-side. The routing rule is kept here, free of `server-only`, so the unit
 * suite can pin it.
 */

export const headerDashboardHrefs = {
  employer: "/company/dashboard",
  candidate: "/profile/dashboard",
} as const;

export type WorkspaceAudience = "candidate" | "employer";

export type HeaderSessionState =
  | { signedIn: false }
  | {
      signedIn: true;
      displayName: string;
      dashboardHref: string;
      isPlatformAdmin: boolean;
      activeWorkspaces: WorkspaceAudience[];
      suspendedWorkspaces: WorkspaceAudience[];
      selectedWorkspace: WorkspaceAudience | null;
    };

export function resolveHeaderDashboardHref(
  selectedWorkspace: WorkspaceAudience | null,
  activeWorkspaces: readonly WorkspaceAudience[],
  isPlatformAdmin = false,
): string {
  if (
    selectedWorkspace &&
    activeWorkspaces.includes(selectedWorkspace)
  ) {
    return headerDashboardHrefs[selectedWorkspace];
  }

  if (activeWorkspaces.includes("candidate")) {
    return headerDashboardHrefs.candidate;
  }

  if (activeWorkspaces.includes("employer")) {
    return headerDashboardHrefs.employer;
  }

  return isPlatformAdmin ? "/admin/accounts" : "/";
}
