"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getLocalePrefix } from "@/i18n/routing";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

export type PendingPaymentConfirmationState = {
  status: "idle" | "success" | "error";
  message:
    | "idle"
    | "confirmed"
    | "unauthorized"
    | "invalid"
    | "notFound"
    | "confirmFailed";
};

const initialState: PendingPaymentConfirmationState = {
  status: "idle",
  message: "idle",
};

/**
 * Confirms the existing WhatsApp/email package request flow.
 * Keep the lookup and admin_confirm_payment RPC on this path: the RPC performs
 * package assignment, request removal and audit logging atomically.
 */
export async function confirmPendingPaymentAction(
  _previousState: PendingPaymentConfirmationState,
  formData: FormData,
): Promise<PendingPaymentConfirmationState> {
  const { user, aal2 } = await getPlatformAdminMfaStatus();
  if (!aal2) {
    return { status: "error", message: "unauthorized" };
  }

  const paymentId = z.string().uuid().safeParse(formData.get("paymentId"));
  if (!paymentId.success) {
    return { status: "error", message: "invalid" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: payment, error: paymentLookupError } = await supabase
    .from("payment_confirmations")
    .select("company_id, package_id")
    .eq("id", paymentId.data)
    .maybeSingle();

  if (paymentLookupError || !payment) {
    console.error("Pending payment lookup failed.", {
      code: paymentLookupError?.code ?? "NOT_FOUND",
    });
    return {
      status: "error",
      message: paymentLookupError ? "confirmFailed" : "notFound",
    };
  }

  const { error: confirmationError } = await supabase.rpc(
    "admin_confirm_payment",
    { _confirmation_id: paymentId.data },
  );

  if (confirmationError) {
    console.error("Payment confirmation failed.", {
      code: confirmationError.code,
      paymentId: paymentId.data,
    });
    return { status: "error", message: "confirmFailed" };
  }

  // Notification is intentionally outside the database transaction. A mail
  // provider outage must never roll back a verified package activation.
  const [
    { data: company, error: companyError },
    { data: jobPackage, error: packageError },
  ] = await Promise.all([
    supabase
      .from("companies")
      .select("name, public_email")
      .eq("id", payment.company_id)
      .maybeSingle(),
    supabase
      .from("job_packages")
      .select("display_name, max_active_jobs")
      .eq("id", payment.package_id)
      .maybeSingle(),
  ]);

  if (companyError || packageError) {
    console.error("Confirmed payment email context could not be loaded.", {
      companyCode: companyError?.code,
      packageCode: packageError?.code,
      paymentId: paymentId.data,
    });
  } else if (company?.public_email && jobPackage) {
    try {
      const { sendPackageActivatedEmail } = await import("@/server/email/mailer");
      await sendPackageActivatedEmail({
        to: company.public_email,
        locale: user.locale,
        companyName: company.name,
        packageName: jobPackage.display_name,
        maxJobs: jobPackage.max_active_jobs,
        expiresAt: null,
      });
    } catch (mailError) {
      console.error("Package activation email failed.", {
        error: mailError instanceof Error ? mailError.name : "unknown_error",
      });
    }
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/payments/pending`);
  revalidatePath(`${prefix}/admin/packages`);

  return { status: "success", message: "confirmed" };
}

export { initialState as initialPendingPaymentConfirmationState };
