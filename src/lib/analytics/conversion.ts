/**
 * Conversion instrumentation for the business events that matter.
 *
 * Google Analytics records page views on its own, which answers "how many
 * people looked" but not "how many people did the thing". The four events here
 * are the outcomes the site exists to produce — a candidate signs up, a
 * candidate applies, an employer registers a company, an employer asks for a
 * quote — so each is sent once, at the moment the server action reports
 * success, and each can be marked as a conversion in GA4.
 *
 * The transport is gated on the same `consent.analytics` flag that gates Google
 * Analytics: an unconsented call is a silent no-op. That keeps the privacy
 * promise intact — nothing leaves the browser until the visitor has agreed.
 */

export type ConversionEventName =
  | "sign_up"
  | "apply_to_job"
  | "company_registered"
  | "sales_lead";

export type ConversionEventParams = Record<
  string,
  string | number | boolean | undefined
>;

type PendingConversion = {
  event: ConversionEventName;
  params: ConversionEventParams;
};

let consentGranted = false;
const pendingConversions: PendingConversion[] = [];

/**
 * Wired from the consent context. Holding the flag here rather than reading
 * storage on every call means a consent withdrawal takes effect immediately.
 */
export function configureConversionTracking(options: {
  analyticsConsent: boolean;
}): void {
  consentGranted = options.analyticsConsent;
  if (!consentGranted) pendingConversions.length = 0;
}

export function isConversionTrackingEnabled(): boolean {
  return consentGranted;
}

/**
 * Sends one conversion. If consent is present but the GA script has not
 * initialized yet, keep the event in memory until GoogleAnalytics flushes it.
 * Nothing is persisted, and withdrawing consent clears the queue immediately.
 *
 * Returns true when the event was sent or safely queued.
 */
export function trackConversion(
  event: ConversionEventName,
  params: ConversionEventParams = {},
): boolean {
  if (!consentGranted) return false;
  if (typeof window === "undefined") return false;

  const gtag = (window as { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof gtag !== "function") {
    pendingConversions.push({ event, params });
    return true;
  }

  gtag("event", event, params);
  return true;
}

/** Flushes in-memory conversions after the GA bootstrap has defined gtag. */
export function flushPendingConversions(): void {
  if (!consentGranted || typeof window === "undefined") return;

  const gtag = (window as { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof gtag !== "function" || pendingConversions.length === 0) return;

  const queued = pendingConversions.splice(0, pendingConversions.length);
  for (const { event, params } of queued) {
    gtag("event", event, params);
  }
}

/** Clears consent and any event that has not yet been sent. */
export function resetConversionTracking(): void {
  consentGranted = false;
  pendingConversions.length = 0;
}
