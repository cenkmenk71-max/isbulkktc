import "server-only";

import { classifyResendApiKey } from "@/server/config/resend-key";
import { getAppBaseUrl } from "@/server/config/app-url";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { isUnsubscribeSigningConfigured } from "@/server/email/unsubscribe-token-core";

const DEFAULT_MARKETING_FROM = "İşBul KKTC <info@isbulkktc.com>";

export type MarketingCampaignReadiness = {
  checks: {
    productionContext: boolean;
    resendKey: boolean;
    fromEmail: boolean;
    cronSecret: boolean;
    consentFlag: boolean;
    unsubscribeSigning: boolean;
    appUrl: boolean;
    serviceRole: boolean;
    suppressionSchema: boolean;
    consentSchema: boolean | null;
    recipientRpc: boolean | null;
  };
  testReady: boolean;
  ready: boolean;
};

/**
 * The marketing mailer uses a monitored, built-in info@ sender when no
 * RESEND_FROM_EMAIL override is supplied. Do not incorrectly mark the
 * production mailer unavailable merely because EMAIL_FROM is unset.
 */
export function isMarketingSenderConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.RESEND_FROM_EMAIL?.trim() || DEFAULT_MARKETING_FROM);
}

export function isMarketingConsentReleaseEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.MARKETING_CAMPAIGN_CONSENT_READY === "true";
}

/**
 * Read-only readiness inspection for the MFA-protected admin screen.
 * It never fetches recipient addresses and never sends mail. The recipient RPC
 * probe uses the maximum UUID cursor, so its result must be empty. Consent
 * schema/RPC probes remain skipped until the explicit release flag is enabled.
 */
export async function getMarketingCampaignReadiness(): Promise<MarketingCampaignReadiness> {
  const checks: MarketingCampaignReadiness["checks"] = {
    productionContext:
      process.env.NODE_ENV === "production" &&
      (process.env.VERCEL_ENV === undefined || process.env.VERCEL_ENV === "production"),
    resendKey: classifyResendApiKey(process.env.RESEND_API_KEY) === "present",
    fromEmail: isMarketingSenderConfigured(),
    cronSecret: Boolean(process.env.MARKETING_CRON_SECRET?.trim()),
    consentFlag: isMarketingConsentReleaseEnabled(),
    unsubscribeSigning: isUnsubscribeSigningConfigured(),
    appUrl: false,
    serviceRole: false,
    suppressionSchema: false,
    consentSchema: null,
    recipientRpc: null,
  };

  try {
    getAppBaseUrl();
    checks.appUrl = true;
  } catch {
    checks.appUrl = false;
  }

  let supabase: ReturnType<typeof createSupabaseServiceClient> | null = null;
  try {
    supabase = createSupabaseServiceClient();
    checks.serviceRole = true;

    const { data, error } = await supabase
      .from("email_engagement_optouts")
      .select("email")
      .limit(0);
    checks.suppressionSchema = !error && Array.isArray(data);
  } catch {
    checks.serviceRole = false;
    checks.suppressionSchema = false;
  }

  if (checks.consentFlag && supabase) {
    try {
      const { data, error } = await supabase
        .from("sales_leads")
        .select(
          "marketing_consent,marketing_consent_requested_at,marketing_consent_at,marketing_consent_version",
        )
        .limit(0);
      checks.consentSchema = !error && Array.isArray(data);

      if (checks.consentSchema) {
        const { data: recipients, error: recipientError } = await supabase.rpc(
          "list_marketing_recipients",
          {
            _after: "ffffffff-ffff-ffff-ffff-ffffffffffff",
            _batch_size: 1,
          },
        );
        checks.recipientRpc =
          !recipientError && Array.isArray(recipients) && recipients.length === 0;
      } else {
        checks.recipientRpc = false;
      }
    } catch {
      checks.consentSchema = false;
      checks.recipientRpc = false;
    }
  } else if (checks.consentFlag) {
    checks.consentSchema = false;
    checks.recipientRpc = false;
  }

  // A one-recipient admin self-test needs the mail service, base URL, signing
  // and suppression lookup. It does not authorize a bulk campaign.
  const testReady =
    checks.productionContext &&
    checks.resendKey &&
    checks.fromEmail &&
    checks.unsubscribeSigning &&
    checks.appUrl &&
    checks.serviceRole &&
    checks.suppressionSchema;

  // The campaign gate is deliberately stricter: the explicit release flag,
  // consent schema and consent-filtered recipient RPC must all be verified.
  const ready = Object.values(checks).every((value) => value === true);
  return { checks, testReady, ready };
}
