"use server";

import { getCurrentUser, hasAssignedPlatformRole } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import {
  resolveHeaderDashboardHref,
  type HeaderSessionState,
} from "./header-session";

/**
 * Hydrate the public header with the user's available workspaces without
 * turning statically rendered public pages into request-time routes.
 */
export async function getHeaderSession(): Promise<HeaderSessionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return { signedIn: false };

  const supabase = await createSupabaseServerClient();
  const [
    { count: employerCount, error: employerError },
    { count: candidateCount, error: candidateError },
  ] = await Promise.all([
    supabase
      .from("company_members")
      .select("company_id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("membership_role", "owner")
      .eq("status", "active"),
    supabase
      .from("candidate_profiles")
      .select("user_id", { count: "exact", head: true })
      .eq("user_id", user.id),
  ]);

  if (employerError) {
    console.warn("The header employer membership lookup failed.", {
      code: employerError.code,
    });
  }
  if (candidateError) {
    console.warn("The header candidate workspace lookup failed.", {
      code: candidateError.code,
    });
  }

  const isPlatformAdmin = await hasAssignedPlatformRole("platform_admin");

  return {
    signedIn: true,
    displayName: user.displayName,
    dashboardHref: resolveHeaderDashboardHref(
      !employerError && (employerCount ?? 0) > 0,
      !candidateError && (candidateCount ?? 0) > 0,
    ),
    isPlatformAdmin,
  };
}
