/**
 * Dedicated DNS-only hostname for authenticated GitHub cron callbacks.
 * Custom domains bypass Vercel deployment SSO, and DNS-only traffic bypasses
 * Cloudflare's proxy protections. The Proxy therefore allows only the two
 * exact cron POST routes below; each handler still requires Bearer auth.
 *
 * This host is not a second public application origin. The announcement
 * handler additionally relies on a service-role recipient RPC that enforces
 * versioned candidate-only email consent; the acquisition handler has its own
 * lead-consent boundary. Each route keeps its own fail-closed checks.
 */
export const MAIL_INGRESS_HOST = "hooks.isbulkktc.com";

const ALLOWED_MAIL_INGRESS_PATHS = new Set([
  "/api/email/acquisition-campaign",
  "/api/email/engagement-digest",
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
