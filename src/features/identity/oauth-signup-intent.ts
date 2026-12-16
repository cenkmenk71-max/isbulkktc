import { isAppLocale, type AppLocale } from "@/i18n/routing";
import { accountAudienceSchema, type AccountAudience } from "./schemas";

export const oauthSignupIntentCookieName = "ib_oauth_signup_intent";
export const oauthSignupIntentMaxAgeSeconds = 15 * 60;

const oauthSignupIntentMaxAgeMs = oauthSignupIntentMaxAgeSeconds * 1_000;
const oauthClockSkewMs = 30_000;

export type OAuthSignupIntent = {
  locale: AppLocale;
  audience: AccountAudience;
  initiatedAt: number;
};

export function createOAuthSignupIntent(
  locale: AppLocale,
  audience: AccountAudience,
  initiatedAt = Date.now(),
): string {
  return `${locale}:${audience}:${initiatedAt}`;
}

export function parseOAuthSignupIntent(
  value: string | undefined,
  now = Date.now(),
): OAuthSignupIntent | null {
  if (!value) return null;

  const [localeValue, audienceValue, timestampValue, ...extra] = value.split(":");
  if (extra.length > 0 || !localeValue || !audienceValue || !timestampValue) {
    return null;
  }

  const audience = accountAudienceSchema.safeParse(audienceValue);
  const initiatedAt = Number(timestampValue);

  if (!isAppLocale(localeValue) || !audience.success || !Number.isSafeInteger(initiatedAt)) {
    return null;
  }
  if (
    initiatedAt < now - oauthSignupIntentMaxAgeMs - oauthClockSkewMs ||
    initiatedAt > now + oauthClockSkewMs
  ) {
    return null;
  }

  return { locale: localeValue, audience: audience.data, initiatedAt };
}

/**
 * Email templates read Data.locale (user_metadata.locale) and cannot reach
 * profiles. OAuth accounts arrive with provider claims, so the callback merges
 * the selected locale without discarding those claims.
 */
export function mergeLocaleIntoUserMetadata(
  metadata: Record<string, unknown> | null | undefined,
  locale: AppLocale,
): Record<string, unknown> {
  return { ...metadata, locale };
}

export function isNewOAuthAccount(
  createdAt: string,
  intent: OAuthSignupIntent,
  now = Date.now(),
): boolean {
  const createdAtMs = Date.parse(createdAt);

  return (
    Number.isFinite(createdAtMs) &&
    intent.initiatedAt >= now - oauthSignupIntentMaxAgeMs - oauthClockSkewMs &&
    intent.initiatedAt <= now + oauthClockSkewMs &&
    createdAtMs >= intent.initiatedAt - oauthClockSkewMs &&
    createdAtMs <= now + oauthClockSkewMs
  );
}
