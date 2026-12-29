/**
 * Restricted server-to-server ingress hostname for signed Resend webhooks and
 * the two authenticated GitHub campaign callbacks. The Cloudflare Worker
 * reaches this host only after the exact host/path/method allowlist succeeds.
 *
 * Each endpoint keeps its own cryptographic signature or Bearer check, bounded
 * body and no-store response. This is not a second public application origin.
 */
export const MAIL_INGRESS_HOST = "hooks.isbulkktc.com";

const ALLOWED_MAIL_INGRESS_PATHS = new Set([
  "/api/email/acquisition-campaign",
  "/api/email/engagement-digest",
  "/api/email/resend-webhook",
]);

export function isMailIngressHost(hostname: string): boolean {
  return hostname.toLowerCase().replace(/\.$/, "") === MAIL_INGRESS_HOST;
}

export function isAllowedMailIngressRequest(
  method: string,
  pathname: string,
): boolean {
  return method.toUpperCase() === "POST" && ALLOWED_MAIL_INGRESS_PATHS.has(pathname);
}
