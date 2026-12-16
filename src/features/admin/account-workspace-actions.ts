"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAppLocale } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";

const workspaceStatusSchema = z.object({
  userId: z.string().uuid(),
  accountType: z.enum(["candidate", "employer"]),
  enabled: z.enum(["true", "false"]),
  locale: z.string().refine(isAppLocale),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
});

function resultHref(input: {
  locale: string;
  status: "updated" | "failed" | "denied";
  q?: string;
  page?: number;
}): string {
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  params.set("workspace", input.status);
  return `/${input.locale}/admin/accounts?${params.toString()}`;
}

/**
 * Changes one persistent workspace entitlement through the database's
 * AAL2-gated SECURITY DEFINER RPC. The actor is always derived from the
 * authenticated Supabase session; no client-supplied actor or role is trusted.
 */
export async function setUserWorkspaceStatusAction(
  formData: FormData,
): Promise<never> {
  const parsed = workspaceStatusSchema.safeParse({
    userId: formData.get("userId"),
    accountType: formData.get("accountType"),
    enabled: formData.get("enabled"),
    locale: formData.get("locale"),
    q: formData.get("q") || undefined,
    page: formData.get("page") || undefined,
  });

  if (!parsed.success) {
    redirect("/admin/accounts?workspace=failed");
  }

  const input = parsed.data;
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    redirect(resultHref({ ...input, status: "denied" }));
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_user_account_type", {
    _user_id: input.userId,
    _account_type: input.accountType,
    _enabled: input.enabled === "true",
  });

  if (error) {
    console.error("Administrator workspace classification update failed.", {
      code: error.code,
    });
    redirect(resultHref({ ...input, status: "failed" }));
  }

  revalidatePath(`/${input.locale}/admin/accounts`, "page");
  redirect(resultHref({ ...input, status: "updated" }));
}
