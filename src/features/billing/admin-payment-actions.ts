"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getLocalePrefix, routing } from "@/i18n/routing";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import {
  reconciliationSchema,
  paymentInstructionsUpdateSchema,
} from "@/features/billing/schemas";
import {
  reconcilePayment,
  reviewPaymentSubmission,
  savePaymentInstructions,
} from "@/server/dal/billing";

export type AdminBillingActionState = {
  status: "idle" | "success" | "error";
  message:
    | "idle"
    | "saved"
    | "reviewStarted"
    | "reconciled"
    | "unauthorized"
    | "invalid"
    | "saveFailed"
    | "reviewFailed"
    | "reconcileFailed"
    | "acceptanceUnavailable";
};

function actionError(
  message: AdminBillingActionState["message"],
): AdminBillingActionState {
  return { status: "error", message };
}

async function requireCurrentAdminMfa() {
  const { user, aal2 } = await getPlatformAdminMfaStatus();
  return aal2 ? user : null;
}

function invalidatePaymentConsole(locale: (typeof routing.locales)[number]) {
  revalidatePath(`${getLocalePrefix(locale)}/admin/payments/pending`);
  revalidatePath(`${getLocalePrefix(locale)}/admin/packages`);
}

export async function savePaymentInstructionsAction(
  _previousState: AdminBillingActionState,
  formData: FormData,
): Promise<AdminBillingActionState> {
  const user = await requireCurrentAdminMfa();
  if (!user) return actionError("unauthorized");

  const result = paymentInstructionsUpdateSchema.safeParse({
    beneficiaryName: formData.get("beneficiaryName"),
    bankName: formData.get("bankName"),
    ibanRestrictedValue: formData.get("ibanRestrictedValue"),
    currency: formData.get("currency") || "TRY",
    instructions: formData.get("instructions") || null,
    activeFrom: new Date().toISOString(),
    activeTo: null,
  });
  if (!result.success) return actionError("invalid");

  try {
    await savePaymentInstructions(result.data);
    invalidatePaymentConsole(
      routing.locales.find((locale) => locale === user.locale) ?? "tr",
    );
    return { status: "success", message: "saved" };
  } catch (error) {
    console.error("Admin payment instruction save failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return actionError("saveFailed");
  }
}

export async function reviewPaymentSubmissionAction(
  _previousState: AdminBillingActionState,
  formData: FormData,
): Promise<AdminBillingActionState> {
  const user = await requireCurrentAdminMfa();
  if (!user) return actionError("unauthorized");

  const result = z.object({
    orderId: z.string().uuid(),
    submissionId: z.string().uuid(),
  }).safeParse({
    orderId: formData.get("orderId"),
    submissionId: formData.get("submissionId"),
  });
  if (!result.success) return actionError("invalid");

  try {
    await reviewPaymentSubmission(result.data.orderId, result.data.submissionId);
    invalidatePaymentConsole(
      routing.locales.find((locale) => locale === user.locale) ?? "tr",
    );
    return { status: "success", message: "reviewStarted" };
  } catch (error) {
    console.error("Admin payment review start failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return actionError("reviewFailed");
  }
}

export async function reconcilePaymentAction(
  _previousState: AdminBillingActionState,
  formData: FormData,
): Promise<AdminBillingActionState> {
  const user = await requireCurrentAdminMfa();
  if (!user) return actionError("unauthorized");

  const result = reconciliationSchema.safeParse({
    orderId: formData.get("orderId"),
    submissionId: formData.get("submissionId"),
    decision: formData.get("decision"),
    bankReferenceNormalized: formData.get("bankReferenceNormalized"),
    notes: formData.get("notes") || null,
  });
  if (!result.success) return actionError("invalid");

  // Accepted transfers currently grant credits, while the production job
  // publication path still consumes legacy package assignments. Do not accept
  // real money until those entitlements are connected end to end.
  if (result.data.decision === "accepted") {
    return actionError("acceptanceUnavailable");
  }

  try {
    await reconcilePayment(result.data);
    invalidatePaymentConsole(
      routing.locales.find((locale) => locale === user.locale) ?? "tr",
    );
    return { status: "success", message: "reconciled" };
  } catch (error) {
    console.error("Admin payment reconciliation failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return actionError("reconcileFailed");
  }
}
