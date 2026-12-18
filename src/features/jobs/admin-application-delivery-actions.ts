"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getLocalePrefix } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, getPlatformAdminMfaStatus, hasAssignedPlatformRole } from "@/server/dal/user";
import { dispatchApplicationNotifications } from "@/server/notifications/dispatch-application-notifications";

export type AdminApplicationDeliveryState = {
  status: "idle" | "error" | "success";
  message: "idle" | "unauthorized" | "invalid" | "failed" | "saved";
  queued?: number;
  withoutResume?: number;
};

const inputSchema = z.object({
  jobId: z.string().uuid(),
  recipientEmail: z.string().trim().toLowerCase().email().max(254).or(z.literal("")),
});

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
  });
  if (!parsed.success) return { status: "error", message: "invalid" };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_update_job_application_contact", {
    _job_id: parsed.data.jobId,
    _recipient_email: parsed.data.recipientEmail || null,
    _recipient_whatsapp_phone: null,
    _whatsapp_opt_in: false,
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
    withoutResume?: unknown;
  } | null;
  if (
    !result ||
    typeof result.queued !== "number" ||
    typeof result.withoutResume !== "number" ||
    !Number.isSafeInteger(result.queued) ||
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
    withoutResume: result.withoutResume,
  };
}
