"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { getLocalePrefix } from "@/i18n/routing";

const ProspectUpdateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "researching", "contacted", "qualified", "converted", "not_interested", "archived"]),
  internalNotes: z.string().trim().max(2000),
  verifiedPhone: z.string().trim().max(80),
  verifiedEmail: z.union([z.literal(""), z.string().trim().email().max(254)]),
});

export async function updateCompanyProspect(formData: FormData): Promise<void> {
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2 || mfa.user.status !== "active") {
    throw new Error("An active MFA-verified platform administrator is required.");
  }

  const parsed = ProspectUpdateSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
    internalNotes: formData.get("internalNotes") ?? "",
    verifiedPhone: formData.get("verifiedPhone") ?? "",
    verifiedEmail: formData.get("verifiedEmail") ?? "",
  });
  if (!parsed.success) throw new Error("The prospect update is invalid.");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("company_prospects")
    .update({
      status: parsed.data.status,
      internal_notes: parsed.data.internalNotes || null,
      contact_phone_verified: parsed.data.verifiedPhone || null,
      contact_email_verified: parsed.data.verifiedEmail || null,
    })
    .eq("id", parsed.data.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    console.error("Company prospect update failed.", { code: error?.code });
    throw new Error("The prospect could not be updated.");
  }

  revalidatePath(`${getLocalePrefix(mfa.user.locale)}/admin/company-prospects`);
}
