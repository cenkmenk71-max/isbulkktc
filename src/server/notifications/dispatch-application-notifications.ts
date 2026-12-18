import "server-only";

export type ApplicationNotificationDispatchResult = {
  ok: boolean;
  claimed: number;
  sent: number;
  failed: number;
  employerSent: number;
  directClaimed: number;
  directSent: number;
  directFailed: number;
  whatsappConfigured: boolean;
  whatsappClaimed: number;
  whatsappSent: number;
  whatsappFailed: number;
  employerAcceptedApplicationIds: string[];
  directAcceptedApplicationIds: string[];
  whatsappAcceptedApplicationIds: string[];
  status?: number;
};

type DispatchOptions = {
  batchSize?: number;
  timeoutMs?: number;
};

/**
 * Drain the transactional application-email outbox after an application has
 * committed. Failure never rolls back or misreports the application itself:
 * the durable outbox remains available for the scheduled retry worker.
 */
export async function dispatchApplicationNotifications(
  options: DispatchOptions = {},
): Promise<ApplicationNotificationDispatchResult> {
  const supabaseUrlValue = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resendApiKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.RESEND_FROM_EMAIL;
  const appUrlValue = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const metaWhatsAppAccessToken = process.env.META_WHATSAPP_ACCESS_TOKEN;
  const metaWhatsAppPhoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID;
  const metaWhatsAppApiVersion = process.env.META_WHATSAPP_API_VERSION ?? "v27.0";
  const metaWhatsAppTemplateName = process.env.META_WHATSAPP_APPLICATION_TEMPLATE_NAME;
  const metaWhatsAppTemplateLanguage = process.env.META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE ?? "tr";
  const metaWhatsAppTemplateApproved = process.env.META_WHATSAPP_TEMPLATE_APPROVED;

  if (!supabaseUrlValue || !serviceKey || !resendApiKey || !emailFrom || !appUrlValue) {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, whatsappConfigured: false, whatsappClaimed: 0, whatsappSent: 0, whatsappFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [], whatsappAcceptedApplicationIds: [] };
  }

  let supabaseUrl: URL;
  let appUrl: URL;
  try {
    supabaseUrl = new URL(supabaseUrlValue);
    appUrl = new URL(appUrlValue);
  } catch {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, whatsappConfigured: false, whatsappClaimed: 0, whatsappSent: 0, whatsappFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [], whatsappAcceptedApplicationIds: [] };
  }

  if (
    supabaseUrl.protocol !== "https:" ||
    appUrl.protocol !== "https:" ||
    !emailFrom.includes("@")
  ) {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, whatsappConfigured: false, whatsappClaimed: 0, whatsappSent: 0, whatsappFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [], whatsappAcceptedApplicationIds: [] };
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 12_000,
  );

  try {
    // Read through globalThis so runtime/test harness overrides of the
    // platform fetch implementation are honoured consistently (Node and Bun).
    const response = await globalThis.fetch(
      new URL("/functions/v1/send-application-notifications", supabaseUrl),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          "Content-Type": "application/json",
          // Credentials are forwarded only server-to-server over TLS. The
          // Edge Function authenticates the service-role bearer first and
          // never logs these headers.
          "x-resend-api-key": resendApiKey,
          "x-resend-from-email-base64": Buffer.from(emailFrom, "utf8").toString("base64"),
          "x-app-url": appUrl.toString(),
          ...(metaWhatsAppAccessToken && metaWhatsAppPhoneNumberId && metaWhatsAppTemplateName && metaWhatsAppTemplateApproved === "true"
            ? {
                "x-meta-whatsapp-access-token": metaWhatsAppAccessToken,
                "x-meta-whatsapp-phone-number-id": metaWhatsAppPhoneNumberId,
                "x-meta-whatsapp-api-version": metaWhatsAppApiVersion,
                "x-meta-whatsapp-template-name": metaWhatsAppTemplateName,
                "x-meta-whatsapp-template-language": metaWhatsAppTemplateLanguage,
                "x-meta-whatsapp-template-approved": "true",
                "x-meta-whatsapp-template-approved": "true",
              }
            : {}),
        },
        body: JSON.stringify({
          _batch_size: Math.max(1, Math.min(options.batchSize ?? 50, 100)),
        }),
        cache: "no-store",
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      console.error("Application notification dispatch was not accepted.", {
        status: response.status,
      });
      return {
        ok: false,
        claimed: 0,
        sent: 0,
        failed: 0,
        employerSent: 0,
        directClaimed: 0,
        directSent: 0,
        directFailed: 0,
        whatsappConfigured: false,
        whatsappClaimed: 0,
        whatsappSent: 0,
        whatsappFailed: 0,
        employerAcceptedApplicationIds: [],
        directAcceptedApplicationIds: [],
        whatsappAcceptedApplicationIds: [],
        status: response.status,
      };
    }

    const value: unknown = await response.json();
    if (
      typeof value !== "object" ||
      value === null ||
      !("claimed" in value) ||
      !("sent" in value) ||
      !("failed" in value) ||
      typeof value.claimed !== "number" ||
      typeof value.sent !== "number" ||
      typeof value.failed !== "number" ||
      !("employer_sent" in value) ||
      typeof value.employer_sent !== "number" ||
      !("direct_claimed" in value) ||
      typeof value.direct_claimed !== "number" ||
      !("direct_sent" in value) ||
      typeof value.direct_sent !== "number" ||
      !("direct_failed" in value) ||
      typeof value.direct_failed !== "number" ||
      !("employer_accepted_application_ids" in value) ||
      !Array.isArray(value.employer_accepted_application_ids) ||
      !value.employer_accepted_application_ids.every((id) => typeof id === "string") ||
      !("direct_accepted_application_ids" in value) ||
      !Array.isArray(value.direct_accepted_application_ids) ||
      !value.direct_accepted_application_ids.every((id) => typeof id === "string") ||
      !( "whatsapp_configured" in value) ||
      typeof value.whatsapp_configured !== "boolean" ||
      !( "whatsapp_claimed" in value) ||
      typeof value.whatsapp_claimed !== "number" ||
      !( "whatsapp_sent" in value) ||
      typeof value.whatsapp_sent !== "number" ||
      !( "whatsapp_failed" in value) ||
      typeof value.whatsapp_failed !== "number" ||
      !( "whatsapp_accepted_application_ids" in value) ||
      !Array.isArray(value.whatsapp_accepted_application_ids) ||
      !value.whatsapp_accepted_application_ids.every((id) => typeof id === "string")
    ) {
      console.error("Application notification worker returned an invalid response.");
      return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, whatsappConfigured: false, whatsappClaimed: 0, whatsappSent: 0, whatsappFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [], whatsappAcceptedApplicationIds: [] };
    }

    return {
      ok: value.failed === 0 && value.direct_failed === 0 && value.whatsapp_failed === 0,
      claimed: value.claimed,
      sent: value.sent,
      failed: value.failed,
      employerSent: value.employer_sent,
      directClaimed: value.direct_claimed,
      directSent: value.direct_sent,
      directFailed: value.direct_failed,
      whatsappConfigured: value.whatsapp_configured,
      whatsappClaimed: value.whatsapp_claimed,
      whatsappSent: value.whatsapp_sent,
      whatsappFailed: value.whatsapp_failed,
      employerAcceptedApplicationIds: value.employer_accepted_application_ids,
      directAcceptedApplicationIds: value.direct_accepted_application_ids,
      whatsappAcceptedApplicationIds: value.whatsapp_accepted_application_ids,
      status: response.status,
    };
  } catch (error) {
    console.error("Application notification dispatch could not reach the worker.", {
      error: error instanceof Error ? error.name : "unknown_error",
      // The message is safe to log: request credentials and bodies are never
      // interpolated into this catch branch.
      detail: error instanceof Error ? error.message : "unknown_error",
    });
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, whatsappConfigured: false, whatsappClaimed: 0, whatsappSent: 0, whatsappFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [], whatsappAcceptedApplicationIds: [] };
  } finally {
    clearTimeout(timeout);
  }
}
