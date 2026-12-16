"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getLocalePrefix } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { requirePlatformRole } from "@/server/dal/user";

const accountWorkspaceAdminSchema = z.object({
  userId: z.string().uuid(),
  accountType: z.enum(["candidate", "employer"]),
  enabled: z.enum(["true", "false"]).transform((value) => value === "true"),
}).strict();

/**
 * Assigns or suspends one workspace for an existing account.
 *
 * The page is AAL2-gated, the action rechecks the active platform-admin role,
 * and the SECURITY DEFINER RPC repeats both role and AAL2 checks before writing
 * its audit record. This never grants a company membership.
 */
export async function setAdminAccountWorkspace(formData: FormData): Promise<void> {
  const admin = await requirePlatformRole("platform_admin");
  const parsed = accountWorkspaceAdminSchema.safeParse({
    userId: formData.get("userId"),
    accountType: formData.get("accountType"),
    enabled: formData.get("enabled"),
  });

  const destination = `${getLocalePrefix(admin.locale)}/admin/accounts`;
  if (!parsed.success) {
    redirect(`${destination}?error=update`);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_user_account_type", {
    _user_id: parsed.data.userId,
    _account_type: parsed.data.accountType,
    _enabled: parsed.data.enabled,
  });

  if (error) {
    console.error("Administrator account workspace update failed.", {
      code: error.code,
    });
    redirect(`${destination}?error=update`);
  }

  revalidatePath(destination);
  redirect(`${destination}?updated=1`);
}
