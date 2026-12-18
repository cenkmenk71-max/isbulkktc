"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getLocalePrefix } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, getPlatformAdminMfaStatus, hasAssignedPlatformRole } from "@/server/dal/user";
import { dispatchApplicationNotifications } from "@/server/notifications/dispatch-application-notifications";

export type AdminApplicationDeliveryState = {
  status: "idle" | "error" | "success";
  message: "idle" | "unauthorized" | "invalid" | "failed" | "saved" | "whatsappUnavailable";
  queued?: number;
  whatsappQueued?: number;
  whatsappConfigured?: boolean;
  withoutResume?: number;
};

const inputSchema = z.object({
  jobId: z.string().uuid(),
  recipientEmail: z.string().trim().toLowerCase().email().max(254).or(z.literal("")),
  recipientWhatsappPhone: z.string().trim().max(32),
  whatsappOptIn: z.boolean(),
});

/**
 * Listing phones in North Cyprus frequently appear in local 05xx, 0 5xx or
 * +90 formats. Normalize only those unambiguous forms; never guess a country
 * code for an arbitrary ten-digit number.
 */
function normalizeWhatsAppPhone(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  let normalized: string;
  if (trimmed.startsWith("+")) {
    normalized = `+${digits}`;
  } else if (digits.startsWith("00") && digits.length > 9) {
    normalized = `+${digits.slice(2)}`;
  } else if (digits.length === 12 && digits.startsWith("90")) {
    normalized = `+${digits}`;
  } else if (digits.length === 11 && digits.startsWith("0")) {
    normalized = `+90${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("5")) {
    normalized = `+90${digits}`;
  } else {
    return null;
  }

  return /^\+[1-9][0-9]{7,14}$/.test(normalized) ? normalized : null;
}

export async function updateAdminJobApplicationContact(
  _previousState: AdminApplicationDeliveryState,
  formData: FormData,
): Promise<AdminApplicationDeliveryState> {
  const user = await getCurrentUser();
  if (
    !user ||
    user.status !== "active" ||
    !(await hasAssignedPlatformRole("platform_admin")) ||
    !(await getPlatformAdminMfaStatus()).aal2
  ) {
    return { status: "error", message: "unauthorized" };
  }

  const parsed = inputSchema.safeParse({
    jobId: formData.get("jobId"),
    recipientEmail: formData.get("recipientEmail") ?? "",
    recipientWhatsappPhone: formData.get("recipientWhatsappPhone") ?? "",
    whatsappOptIn: formData.get("whatsappOptIn") === "on",
  });
  if (!parsed.success) return { status: "error", message: "invalid" };

  const recipientEmail = parsed.data.recipientEmail || null;
  const recipientWhatsappPhone = normalizeWhatsAppPhone(parsed.data.recipientWhatsappPhone);
  const hasPhoneInput = parsed.data.recipientWhatsappPhone.length > 0;
  if (
    (!recipientEmail && !recipientWhatsappPhone) ||
    (hasPhoneInput && (!recipientWhatsappPhone || !parsed.data.whatsappOptIn))
  ) {
    return { status: "error", message: "invalid" };
  }

  const whatsappProviderReady = Boolean(
    process.env.META_WHATSAPP_ACCESS_TOKEN &&
    process.env.META_WHATSAPP_PHONE_NUMBER_ID &&
    process.env.META_WHATSAPP_APP_SECRET &&
    process.env.META_WHATSAPP_VERIFY_TOKEN &&
    process.env.META_WHATSAPP_TEMPLATE_APPROVED === "true" &&
    process.env.META_WHATSAPP_APPLICATION_TEMPLATE_NAME &&
    process.env.META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE
  );
  if (hasPhoneInput && !whatsappProviderReady) {
    return { status: "error", message: "whatsappUnavailable" };
  }

  const supabase = await createSupabaseServerClient();
  const { error: channelError } = await supabase.rpc(
    "admin_set_whatsapp_application_delivery_enabled",
    {
      _enabled: whatsappProviderReady,
      _template_name: whatsappProviderReady
        ? process.env.META_WHATSAPP_APPLICATION_TEMPLATE_NAME
        : null,
      _template_language: whatsappProviderReady
        ? process.env.META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE
        : null,
    },
  );
  if (channelError) {
    console.error("WhatsApp application provider gate could not be updated.", {
      code: channelError.code,
    });
    return { status: "error", message: "failed" };
  }

  const { data, error } = await supabase.rpc("admin_update_job_application_contact", {
    _job_id: parsed.data.jobId,
    _recipient_email: recipientEmail,
    _recipient_whatsapp_phone: recipientWhatsappPhone,
    _whatsapp_opt_in: Boolean(recipientWhatsappPhone && parsed.data.whatsappOptIn),
  });

  if (error) {
    if (error.code === "42501") return { status: "error", message: "unauthorized" };
    if (error.code === "22023") {
      const detail = typeof error.message === "string" ? error.message.toLowerCase() : "";
      return {
        status: "error",
        message: detail.includes("whatsapp application delivery is not configured")
          ? "whatsappUnavailable"
          : "invalid",
      };
    }
    console.error("Admin application delivery recipient update failed.", { code: error.code });
    return { status: "error", message: "failed" };
  }

  const result = data as {
    queued?: unknown;
    whatsappQueued?: unknown;
    withoutResume?: unknown;
  } | null;
  if (
    !result ||
    typeof result.queued !== "number" ||
    typeof result.whatsappQueued !== "number" ||
    typeof result.withoutResume !== "number" ||
    !Number.isSafeInteger(result.queued) ||
    !Number.isSafeInteger(result.whatsappQueued) ||
    !Number.isSafeInteger(result.withoutResume)
  ) {
    return { status: "error", message: "failed" };
  }

  // E-mail and WhatsApp workers are independent. If Meta is not configured or
  // is temporarily unavailable, its durable queue remains pending while the
  // e-mail queue is still drained normally.
  const delivery = await dispatchApplicationNotifications({ batchSize: 50, timeoutMs: 12_000 });
  if (!delivery.ok) {
    console.warn("Admin-configured application CVs remain in a durable delivery retry queue.", {
      directClaimed: delivery.directClaimed,
      directFailed: delivery.directFailed,
      whatsappConfigured: delivery.whatsappConfigured,
      whatsappClaimed: delivery.whatsappClaimed,
      whatsappFailed: delivery.whatsappFailed,
      status: delivery.status,
    });
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/jobs`);

  return {
    status: "success",
    message: "saved",
    queued: result.queued,
    whatsappQueued: result.whatsappQueued,
    whatsappConfigured: whatsappProviderReady,
    withoutResume: result.withoutResume,
  };
}
