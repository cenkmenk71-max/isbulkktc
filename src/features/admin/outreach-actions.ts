"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import {
  getPlatformAdminMfaStatus,
  requirePlatformRole,
} from "@/server/dal/user";
import { sendMarketingEmail } from "@/server/email/mailer";
import {
  isUnsubscribeSigningConfigured,
  unsubscribeUrlFor,
} from "@/server/email/unsubscribe-token-core";
import { getAppBaseUrl } from "@/server/config/app-url";

const MAX_BATCH_SIZE = 25;

const RecipientSchema = z.object({
  companyName: z.string().max(200).optional(),
  email: z.string().email(),
  locale: z.enum(["tr", "en", "ru", "el", "fa", "de", "he"]).default("tr"),
});

const OutreachInputSchema = z.object({
  recipients: z.array(RecipientSchema).max(MAX_BATCH_SIZE).default([]),
  testMode: z.boolean().default(false),
  testEmail: z.string().email().optional(),
});

type OutreachInput = z.infer<typeof OutreachInputSchema>;

type SendResult = {
  email: string;
  status: "sent" | "unsubscribed_skipped" | "invalid_email" | "error";
  message?: string;
};

type OutreachResponse = {
  success: boolean;
  results: SendResult[];
  summary: {
    sent: number;
    skipped: number;
    invalid: number;
    errors: number;
  };
};

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function blockedResponse(email: string, message: string): OutreachResponse {
  return {
    success: false,
    results: [{ email, status: "error", message }],
    summary: { sent: 0, skipped: 0, invalid: 0, errors: 1 },
  };
}

/**
 * The legacy composer is preview/test-only. It must never send to arbitrary
 * addresses or to public company-directory contacts. External campaigns must
 * use the service-role acquisition worker, whose SQL recipient RPC requires
 * confirmed affirmative consent and excludes the central suppression list.
 *
 * A test message is restricted to the platform administrator's own verified
 * mailbox, current AAL2 session, and a successful server-side suppression
 * lookup. Any lookup/configuration error stops the send.
 */
export async function sendOutreachEmails(input: unknown): Promise<OutreachResponse> {
  const admin = await requirePlatformRole("platform_admin");
  const mfa = await getPlatformAdminMfaStatus();

  if (!mfa.aal2) {
    return blockedResponse("", "A current administrator MFA verification is required.");
  }

  const parsed = OutreachInputSchema.safeParse(input);
  if (!parsed.success) {
    return blockedResponse("", "Invalid outreach request.");
  }

  const { recipients, testMode, testEmail } = parsed.data;

  if (!testMode) {
    return {
      success: false,
      results: recipients.map((recipient) => ({
        email: recipient.email,
        status: "error" as const,
        message:
          "Bulk sending is disabled here. Use only the consent-gated acquisition campaign pipeline.",
      })),
      summary: {
        sent: 0,
        skipped: 0,
        invalid: 0,
        errors: Math.max(1, recipients.length),
      },
    };
  }

  if (recipients.length > 0) {
    return blockedResponse("", "A test request cannot include campaign recipients.");
  }

  const adminEmail = normaliseEmail(admin.email ?? "");
  if (!adminEmail || !admin.emailConfirmed) {
    return blockedResponse(
      adminEmail,
      "The administrator account must have a verified email address to send a self-test.",
    );
  }

  if (testEmail && normaliseEmail(testEmail) !== adminEmail) {
    return blockedResponse(
      adminEmail,
      "Test email delivery is restricted to the signed-in administrator's verified mailbox.",
    );
  }

  if (!isUnsubscribeSigningConfigured()) {
    return blockedResponse(adminEmail, "Unsubscribe signing is not configured.");
  }

  let supabase: ReturnType<typeof createSupabaseServiceClient>;
  try {
    supabase = createSupabaseServiceClient();
  } catch {
    return blockedResponse(adminEmail, "The suppression service is unavailable.");
  }

  const { data: optout, error: optoutError } = await supabase
    .from("email_engagement_optouts")
    .select("email")
    .eq("email", adminEmail)
    .maybeSingle();

  if (optoutError) {
    console.error("Admin self-test suppression lookup failed.", {
      code: optoutError.code,
    });
    return blockedResponse(adminEmail, "The suppression status could not be verified. No email was sent.");
  }

  if (optout) {
    return {
      success: false,
      results: [{
        email: adminEmail,
        status: "unsubscribed_skipped",
        message: "This mailbox is on the marketing suppression list.",
      }],
      summary: { sent: 0, skipped: 1, invalid: 0, errors: 0 },
    };
  }

  const unsubscribeUrl = unsubscribeUrlFor(adminEmail, getAppBaseUrl(), admin.locale);
  if (!unsubscribeUrl) {
    return blockedResponse(adminEmail, "A signed unsubscribe URL could not be created.");
  }

  try {
    const accepted = await sendMarketingEmail({
      to: adminEmail,
      locale: admin.locale,
      unsubscribeUrl,
      campaignId: "admin-self-test-" + randomUUID(),
    });

    if (!accepted) {
      return blockedResponse(adminEmail, "The email provider did not accept the self-test.");
    }

    return {
      success: true,
      results: [{ email: adminEmail, status: "sent", message: "Self-test accepted by the email provider." }],
      summary: { sent: 1, skipped: 0, invalid: 0, errors: 0 },
    };
  } catch (error) {
    console.error("Admin self-test failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return blockedResponse(adminEmail, "The self-test could not be sent.");
  }
}
