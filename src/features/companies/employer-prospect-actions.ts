"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getPlatformAdminMfaStatus, hasAssignedPlatformRole } from "@/server/dal/user";
import { getLocalePrefix } from "@/i18n/routing";

type AdminProspectRpc = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const ALLOWED_STATUSES = new Set([
  "new",
  "researching",
  "contacted",
  "verified",
  "converted",
  "closed",
]);

export async function updateEmployerProspect(formData: FormData): Promise<void> {
  const [mfa, isAdmin] = await Promise.all([
    getPlatformAdminMfaStatus(),
    hasAssignedPlatformRole("platform_admin"),
  ]);

  if (!mfa.aal2 || !isAdmin || mfa.user.status !== "active") {
    throw new Error("An active MFA-verified platform administrator is required.");
  }

  const id = String(formData.get("prospectId") ?? "");
  const status = String(formData.get("status") ?? "");
  const internalNote = String(formData.get("internalNote") ?? "");

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
    !ALLOWED_STATUSES.has(status) ||
    internalNote.length > 2000
  ) {
    throw new Error("The employer prospect update is invalid.");
  }

  const supabase = await createSupabaseServerClient();
  const adminRpc = supabase as unknown as AdminProspectRpc;
  const { error } = await adminRpc.rpc("admin_update_employer_prospect", {
    _prospect_id: id,
    _status: status,
    _internal_note: internalNote,
  });

  if (error) {
    console.error("Employer prospect update failed.", { code: error.code });
    throw new Error("The employer prospect could not be updated.");
  }

  revalidatePath("/[locale]/admin/employer-prospects", "page");
  redirect(`${getLocalePrefix(mfa.user.locale)}/admin/employer-prospects?updated=1`);
}
