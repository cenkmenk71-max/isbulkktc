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
  let queued = 0;
  let withoutResume = 0;

  // A private HR address is an optional override. When left blank, the
  // application pipeline uses the public e-mail attached to the job/company.
  if (parsed.data.recipientEmail) {
    const { data, error } = await supabase.rpc("admin_update_job_application_contact", {
      _job_id: parsed.data.jobId,
      _recipient_email: parsed.data.recipientEmail,
      _recipient_whatsapp_phone: null,
      _whatsapp_opt_in: false,
    });

    if (error) {
      if (error.code === "42501") return { status: "error", message: "unauthorized" };
      if (error.code === "22023") return { status: "error", message: "invalid" };
      console.error("Admin application e-mail recipient update failed.", { code: error.code });
      return { status: "error", message: "failed" };
    }

    const result = data as { queued?: unknown; withoutResume?: unknown } | null;
    if (
      !result ||
      typeof result.queued !== "number" ||
      typeof result.withoutResume !== "number" ||
      !Number.isSafeInteger(result.queued) ||
      !Number.isSafeInteger(result.withoutResume)
    ) {
      return { status: "error", message: "failed" };
    }
    queued = result.queued;
    withoutResume = result.withoutResume;
  }

  // This dispatcher sends only e-mail. Normal WhatsApp remains a candidate-side
  // wa.me handoff and never enters a paid provider queue.
  const delivery = await dispatchApplicationNotifications({ batchSize: 50, timeoutMs: 12_000 });
  if (!delivery.ok) {
    console.warn("Admin-configured application CV e-mails remain in the durable retry queue.", {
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
    queued,
    withoutResume,
  };
}
