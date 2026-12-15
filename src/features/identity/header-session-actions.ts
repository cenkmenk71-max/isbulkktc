"use server";

import { getCurrentUser } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import {
  resolveHeaderDashboardHref,
  type HeaderSessionState,
} from "./header-session";
import { hasAssignedPlatformRole } from "@/server/dal/user";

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

  const supabase = await createSupabaseServerClient();
  const { data: accountTypes, error } = await supabase
    .from("user_account_types")
    .select("account_type")
    .eq("user_id", user.id)
    .eq("status", "active");

  if (error) {
    console.warn("The header workspace lookup failed.", { code: error.code });
  }
  const activeTypes = new Set((accountTypes ?? []).map(({ account_type }) => account_type));
  const hasCandidateWorkspace = activeTypes.has("candidate");
  const hasEmployerWorkspace = activeTypes.has("employer");
  const isPlatformAdmin = await hasAssignedPlatformRole("platform_admin");

  return {
    signedIn: true,
    displayName: user.displayName,
    dashboardHref: resolveHeaderDashboardHref(hasEmployerWorkspace, hasCandidateWorkspace),
    isPlatformAdmin,
    hasCandidateWorkspace,
    hasEmployerWorkspace,
  };
}
