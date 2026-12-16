/**
 * Session state the global header renders, plus the pure routing rule behind it.
 *
 * The header is hydrated client-side so statically prerendered public pages do
 * not become dynamic merely to read cookies. Workspace links reflect the user's
 * active account types; company access is still checked independently by the
 * company DAL and company_members RLS policies.
 */

export const headerDashboardHrefs = {
  employer: "/company/dashboard",
  candidate: "/profile/dashboard",
  home: "/",
} as const;

export type HeaderSessionState =
  | { signedIn: false }
  | {
      signedIn: true;
      displayName: string;
      dashboardHref: string;
      isPlatformAdmin: boolean;
      candidateWorkspace: boolean;
      employerWorkspace: boolean;
      candidateWorkspaceSuspended: boolean;
      employerWorkspaceSuspended: boolean;
    };

export function resolveHeaderDashboardHref(
  candidateWorkspace: boolean,
  employerWorkspace: boolean,
): string {
  if (candidateWorkspace) return headerDashboardHrefs.candidate;
  if (employerWorkspace) return headerDashboardHrefs.employer;
  return headerDashboardHrefs.home;
}
