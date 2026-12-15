/**
 * Shared-header workspace state. Account types select available workspaces;
 * company_members separately authorize access to company resources.
 */
export const headerDashboardHrefs = {
  employer: "/company/dashboard",
  candidate: "/profile/dashboard",
} as const;

export type HeaderSessionState =
  | { signedIn: false }
  | {
      signedIn: true;
      displayName: string;
      dashboardHref: string;
      isPlatformAdmin: boolean;
      hasCandidateWorkspace: boolean;
      hasEmployerWorkspace: boolean;
    };

export function resolveHeaderDashboardHref(
  hasEmployerWorkspace: boolean,
  hasCandidateWorkspace: boolean,
): string {
  if (hasEmployerWorkspace) return headerDashboardHrefs.employer;
  if (hasCandidateWorkspace) return headerDashboardHrefs.candidate;
  return "/login";
}
