"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getLocalePrefix, isAppLocale } from "@/i18n/routing";
import { getCurrentUser } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

const transferSchema = z.object({
  confirmationId: z.string().uuid(),
  companyId: z.string().uuid(),
  senderName: z.string().trim().min(2).max(120),
  transferReference: z.string().trim().min(2).max(128),
  transferredAt: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/),
  locale: z.string(),
}).strict();

export async function submitPackagePaymentAction(formData: FormData): Promise<void> {
  const rawLocale = String(formData.get("locale") ?? "");
  const locale = isAppLocale(rawLocale) ? rawLocale : "tr";
  const parsed = transferSchema.safeParse({
    confirmationId: formData.get("confirmationId"), companyId: formData.get("companyId"),
    senderName: formData.get("senderName"), transferReference: formData.get("transferReference"),
    transferredAt: formData.get("transferredAt"), locale: rawLocale,
  });
  const companyId = parsed.success ? parsed.data.companyId : String(formData.get("companyId") ?? "");
  const billingPath = `${getLocalePrefix(locale)}/company/billing?company=${encodeURIComponent(companyId)}`;
  if (!parsed.success) redirect(`${billingPath}&paymentStatus=invalid`);
  const user = await getCurrentUser();
  if (!user || user.status !== "active") redirect(`${getLocalePrefix(locale)}/login?audience=employer`);
  const transferredAt = new Date(`${parsed.data.transferredAt}T12:00:00.000Z`);
  if (Number.isNaN(transferredAt.getTime())) redirect(`${billingPath}&paymentStatus=invalid`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("submit_package_payment", {
    _confirmation_id: parsed.data.confirmationId, _sender_name: parsed.data.senderName,
    _transfer_reference: parsed.data.transferReference, _transferred_at: transferredAt.toISOString(),
  });
  if (error) {
    console.error("Employer IBAN transfer notification failed.", { code: error.code });
    const status = error.code === "23505" ? "duplicateReference" : error.code === "22023" ? "invalid" : "failed";
    redirect(`${billingPath}&paymentStatus=${status}`);
  }
  revalidatePath(`${getLocalePrefix(locale)}/company/billing`);
  revalidatePath(`${getLocalePrefix(locale)}/admin/payments/pending`);
  redirect(`${billingPath}&paymentStatus=reported`);
}
