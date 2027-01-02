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

const ALLOWED_WORKERS_DEV_INGRESS_PATHS = new Set([
  ...ALLOWED_MAIL_INGRESS_PATHS,
  "/api/push/dispatch",
]);

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

export function isMailIngressHost(hostname: string): boolean {
  return normalizeHostname(hostname) === MAIL_INGRESS_HOST;
}

/**
 * The production Worker exposes workers.dev only as a restricted server-to-server
 * ingress. The expected host is injected from the Cloudflare account's actual
 * Workers subdomain; an empty/unset value never matches.
 */
export function isWorkersDevMailIngressHost(
  hostname: string,
  expectedHostname: string | undefined,
): boolean {
  if (!expectedHostname) return false;
  return normalizeHostname(hostname) === normalizeHostname(expectedHostname);
}

export function isAllowedMailIngressRequest(
  method: string,
  pathname: string,
): boolean {
  return method.toUpperCase() === "POST" && ALLOWED_MAIL_INGRESS_PATHS.has(pathname);
}

export function isAllowedWorkersDevIngressRequest(
  method: string,
  pathname: string,
): boolean {
  return (
    method.toUpperCase() === "POST" &&
    ALLOWED_WORKERS_DEV_INGRESS_PATHS.has(pathname)
  );
}
