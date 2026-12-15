/**
 * Session state the global header renders, plus the pure routing rule behind it.
 *
 * The header is intentionally routed to a central workspace chooser. Candidate
 * and employer workspaces are independent capabilities under one Auth identity;
 * the header must not guess a single dashboard from company membership.
 */

export const headerDashboardHrefs = {
  workspace: "/workspace",
} as const;

export type HeaderSessionState =
  | { signedIn: false }
  | { signedIn: true; displayName: string; dashboardHref: string; isPlatformAdmin: boolean };

export function resolveHeaderDashboardHref(): string {
  return headerDashboardHrefs.workspace;
}
