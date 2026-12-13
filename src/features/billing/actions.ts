"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getLocalePrefix, type AppLocale } from "@/i18n/routing";
import { requireAuthenticatedUser } from "@/server/dal/user";
import {
  createCompanyOrder,
  submitCompanyPayment,
  savePaymentInstructions,
  reviewPaymentSubmission,
  reconcilePayment,
} from "@/server/dal/billing";

function value(formData: FormData, key: string): string {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
}

function companyBillingPath(locale: AppLocale, companyId: string): string {
  return `${getLocalePrefix(locale)}/company/billing?company=${encodeURIComponent(companyId)}`;
}

function adminPaymentPath(locale: AppLocale, route: "bank-transfers" | "instructions"): string {
  return `${getLocalePrefix(locale)}/admin/payments/${route}`;
}

export async function createCompanyOrderAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser({ audience: "employer" });
  const companyId = value(formData, "companyId");
  const listingPlanCode = value(formData, "listingPlanCode");
  const durationValue = Number(value(formData, "durationDays"));
  const basePath = companyBillingPath(user.locale, companyId);

  if (![1, 7, 30].includes(durationValue)) {
    redirect(`${basePath}&error=order`);
  }

  let orderId: string;
  try {
    orderId = await createCompanyOrder({
      companyId,
      listingPlanCode,
      durationDays: durationValue as 1 | 7 | 30,
    });
  } catch (error) {
    console.error("Company bank-transfer order could not be created.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    redirect(`${basePath}&error=order`);
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/company/billing`);
  redirect(`${basePath}&order=${encodeURIComponent(orderId)}`);
}

export async function submitCompanyPaymentAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser({ audience: "employer" });
  const orderId = value(formData, "orderId");
  const companyId = value(formData, "companyId");
  const basePath = companyBillingPath(user.locale, companyId);

  try {
    const transferredAt = value(formData, "transferredAt");
    await submitCompanyPayment({
      orderId,
      senderName: value(formData, "senderName"),
      transferReference: value(formData, "transferReference"),
      transferredAt,
    });
  } catch (error) {
    console.error("Company bank-transfer notice could not be submitted.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    redirect(`${basePath}&order=${encodeURIComponent(orderId)}&error=payment`);
  }

  revalidatePath(basePath);
  redirect(`${basePath}&order=${encodeURIComponent(orderId)}&submitted=1`);
}

export async function savePaymentInstructionsAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const basePath = adminPaymentPath(user.locale, "instructions");

  try {
    await savePaymentInstructions({
      beneficiaryName: value(formData, "beneficiaryName"),
      bankName: value(formData, "bankName"),
      ibanRestrictedValue: value(formData, "ibanRestrictedValue"),
      currency: "TRY",
      instructions: value(formData, "instructions") || null,
      activeTo: null,
    });
  } catch (error) {
    console.error("Bank transfer instructions could not be saved.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    redirect(`${basePath}?error=save`);
  }

  revalidatePath(basePath);
  revalidatePath(adminPaymentPath(user.locale, "bank-transfers"));
  redirect(`${basePath}?saved=1`);
}

export async function startBankTransferReviewAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const basePath = adminPaymentPath(user.locale, "bank-transfers");
  const orderId = value(formData, "orderId");
  const submissionId = value(formData, "submissionId");

  try {
    await reviewPaymentSubmission(orderId, submissionId);
  } catch (error) {
    console.error("Bank transfer review could not be started.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    redirect(`${basePath}?error=review`);
  }

  revalidatePath(basePath);
  redirect(`${basePath}?reviewed=1`);
}

export async function reconcileBankTransferAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const basePath = adminPaymentPath(user.locale, "bank-transfers");
  const decision = value(formData, "decision");

  try {
    await reconcilePayment({
      orderId: value(formData, "orderId"),
      submissionId: value(formData, "submissionId"),
      decision: decision as "accepted" | "rejected",
      bankReferenceNormalized: value(formData, "bankReferenceNormalized") || null,
      notes: value(formData, "notes") || null,
    });
  } catch (error) {
    console.error("Bank transfer reconciliation failed.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    redirect(`${basePath}?error=reconcile`);
  }

  revalidatePath(basePath);
  revalidatePath(adminPaymentPath(user.locale, "instructions"));
  redirect(`${basePath}?reconciled=1`);
}
