"use server";

import {
  getCurrentUser,
  getUserAccountTypes,
  hasAssignedPlatformRole,
} from "@/server/dal/user";
import {
  resolveHeaderDashboardHref,
  type HeaderSessionState,
} from "./header-session";

/**
 * Session state for the global header.
 *
 * The action only exposes the user's own workspace flags. Company resource
 * access is not inferred here: the company DAL and RLS still require an active
 * company_members record for the specific company.
 */
export async function getHeaderSession(): Promise<HeaderSessionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return { signedIn: false };

  const [types, isPlatformAdmin] = await Promise.all([
    getUserAccountTypes(),
    hasAssignedPlatformRole("platform_admin"),
  ]);

  const candidateWorkspace = types.active.includes("candidate");
  const employerWorkspace = types.active.includes("employer");

  return {
    signedIn: true,
    displayName: user.displayName,
    dashboardHref: resolveHeaderDashboardHref(
      candidateWorkspace,
      employerWorkspace,
    ),
    isPlatformAdmin,
    candidateWorkspace,
    employerWorkspace,
    candidateWorkspaceSuspended: types.suspended.includes("candidate"),
    employerWorkspaceSuspended: types.suspended.includes("employer"),
  };
}
