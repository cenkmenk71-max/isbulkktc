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
  employerAcceptedApplicationIds: string[];
  directAcceptedApplicationIds: string[];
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

  if (!supabaseUrlValue || !serviceKey || !resendApiKey || !emailFrom || !appUrlValue) {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [] };
  }

  let supabaseUrl: URL;
  let appUrl: URL;
  try {
    supabaseUrl = new URL(supabaseUrlValue);
    appUrl = new URL(appUrlValue);
  } catch {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [] };
  }

  if (
    supabaseUrl.protocol !== "https:" ||
    appUrl.protocol !== "https:" ||
    !emailFrom.includes("@")
  ) {
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [] };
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
        employerAcceptedApplicationIds: [],
        directAcceptedApplicationIds: [],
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
      !("employer_delivered_application_ids" in value) ||
      !Array.isArray(value.employer_delivered_application_ids) ||
      !value.employer_delivered_application_ids.every((id) => typeof id === "string") ||
      !("direct_delivered_application_ids" in value) ||
      !Array.isArray(value.direct_delivered_application_ids) ||
      !value.direct_delivered_application_ids.every((id) => typeof id === "string")
    ) {
      console.error("Application notification worker returned an invalid response.");
      return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [] };
    }

    return {
      ok: value.failed === 0 && value.direct_failed === 0,
      claimed: value.claimed,
      sent: value.sent,
      failed: value.failed,
      employerSent: value.employer_sent,
      directClaimed: value.direct_claimed,
      directSent: value.direct_sent,
      directFailed: value.direct_failed,
      employerAcceptedApplicationIds: value.employer_delivered_application_ids,
      directAcceptedApplicationIds: value.direct_delivered_application_ids,
      status: response.status,
    };
  } catch (error) {
    console.error("Application notification dispatch could not reach the worker.", {
      error: error instanceof Error ? error.name : "unknown_error",
      // The message is safe to log: request credentials and bodies are never
      // interpolated into this catch branch.
      detail: error instanceof Error ? error.message : "unknown_error",
    });
    return { ok: false, claimed: 0, sent: 0, failed: 0, employerSent: 0, directClaimed: 0, directSent: 0, directFailed: 0, employerAcceptedApplicationIds: [], directAcceptedApplicationIds: [] };
  } finally {
    clearTimeout(timeout);
  }
}
