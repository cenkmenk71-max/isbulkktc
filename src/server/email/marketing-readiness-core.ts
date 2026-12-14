export const DEFAULT_MARKETING_FROM = "İşBul KKTC <info@isbulkktc.com>";

/**
 * Mirror the real marketing mailer: RESEND_FROM_EMAIL is an optional override;
 * otherwise the production sender is the built-in monitored info@ address.
 */
export function isMarketingSenderConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.RESEND_FROM_EMAIL?.trim() || DEFAULT_MARKETING_FROM);
}

/** Campaign release requires the exact explicit flag, not truthy aliases. */
export function isMarketingConsentReleaseEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.MARKETING_CAMPAIGN_CONSENT_READY === "true";
}
