import "server-only";

import { classifyResendApiKey } from "@/server/config/resend-key";
import { getAppBaseUrl } from "@/server/config/app-url";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { isUnsubscribeSigningConfigured } from "@/server/email/unsubscribe-token-core";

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
 * Read-only readiness inspection for the MFA-protected admin screen.
 * It never fetches recipient addresses and never sends mail. The recipient RPC
 * probe uses the maximum UUID cursor, so its result must be empty.
 * Consent-specific database checks are skipped until the release flag is on.
 */
export async function getMarketingCampaignReadiness(): Promise<MarketingCampaignReadiness> {
  const checks: MarketingCampaignReadiness["checks"] = {
    productionContext:
      process.env.NODE_ENV === "production" &&
      (process.env.VERCEL_ENV === undefined || process.env.VERCEL_ENV === "production"),
    resendKey: classifyResendApiKey(process.env.RESEND_API_KEY) === "present",
    fromEmail: Boolean((process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL)?.trim()),
    cronSecret: Boolean(process.env.MARKETING_CRON_SECRET?.trim()),
    consentFlag: process.env.MARKETING_CAMPAIGN_CONSENT_READY === "true",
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
        .select("marketing_consent,marketing_consent_requested_at,marketing_consent_at,marketing_consent_version")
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

  const testReady =
    checks.productionContext &&
    checks.resendKey &&
    checks.fromEmail &&
    checks.unsubscribeSigning &&
    checks.appUrl &&
    checks.serviceRole &&
    checks.suppressionSchema;

  const ready = Object.values(checks).every((value) => value === true);
  return { checks, testReady, ready };
}
