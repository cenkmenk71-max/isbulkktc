"use server";

import { getCurrentUser, getUserAccountWorkspaces, hasAssignedPlatformRole } from "@/server/dal/user";
import {
  resolveHeaderDashboardHref,
  type HeaderSessionState,
} from "./header-session";

/**
 * Session state for the global header.
 *
 * A server action (not a layout read) so the statically prerendered public
 * routes keep their static shell: the layout never calls `cookies()`, and the
 * header hydrates the signed-in variant on the client. Fails closed — any
 * lookup problem reports the signed-out state rather than a broken header.
 */
export async function getHeaderSession(): Promise<HeaderSessionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return { signedIn: false };

  const workspaces = await getUserAccountWorkspaces();
  const isPlatformAdmin = await hasAssignedPlatformRole("platform_admin");

  return {
    signedIn: true,
    displayName: user.displayName,
    dashboardHref: resolveHeaderDashboardHref(
      user.accountAudience,
      workspaces.active,
      isPlatformAdmin,
    ),
    isPlatformAdmin,
    activeWorkspaces: workspaces.active,
    suspendedWorkspaces: workspaces.suspended,
    selectedWorkspace: user.accountAudience,
  };
}
