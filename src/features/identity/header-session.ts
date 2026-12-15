/**
 * Session state the public header renders, plus the deterministic destination
 * rule for users who may own both workspaces.
 *
 * A candidate profile and an active employer company membership are separate
 * records. If both exist, the public account link opens the workspace centre;
 * neither panel links directly to its peer.
 */

export const headerDashboardHrefs = {
  employer: "/company/dashboard",
  candidate: "/profile/dashboard",
  workspaces: "/workspaces",
} as const;

export type HeaderSessionState =
  | { signedIn: false }
  | { signedIn: true; displayName: string; dashboardHref: string; isPlatformAdmin: boolean };

export function resolveHeaderDashboardHref(
  hasEmployerMembership: boolean,
  hasCandidateProfile: boolean,
): string {
  if (hasEmployerMembership && hasCandidateProfile) {
    return headerDashboardHrefs.workspaces;
  }
  if (hasEmployerMembership) return headerDashboardHrefs.employer;
  if (hasCandidateProfile) return headerDashboardHrefs.candidate;
  return headerDashboardHrefs.workspaces;
}
