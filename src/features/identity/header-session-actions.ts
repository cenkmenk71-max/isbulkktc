"use server";

import { getCurrentUser, hasAssignedPlatformRole } from "@/server/dal/user";
import {
  resolveHeaderDashboardHref,
  type HeaderSessionState,
} from "./header-session";

/**
 * Session state for the global header.
 *
 * A server action (not a layout read) so statically prerendered public routes
 * keep their static shell. The header always points to the central workspace
 * chooser; membership checks remain inside the company-scoped DAL.
 */
export async function getHeaderSession(): Promise<HeaderSessionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return { signedIn: false };

  const isPlatformAdmin = await hasAssignedPlatformRole("platform_admin");

  return {
    signedIn: true,
    displayName: user.displayName,
    dashboardHref: resolveHeaderDashboardHref(),
    isPlatformAdmin,
  };
}
