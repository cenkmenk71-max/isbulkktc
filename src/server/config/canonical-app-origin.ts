/**
 * Keeps production requests on the one configured application origin.
 *
 * Auth cookies are host-only. A production Vercel deployment can be reached
 * through several *.vercel.app aliases, but OAuth redirect URLs are generated
 * from NEXT_PUBLIC_APP_URL. Serving the login page on an alias and then
 * redirecting the provider back to the canonical origin loses the PKCE cookie.
 */
export function resolveProductionCanonicalRedirect(
  requestUrl: URL,
  configuredOrigin: string | undefined,
  vercelEnvironment: string | undefined,
): URL | null {
  if (vercelEnvironment !== "production") return null;

  if (!configuredOrigin) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL (or APP_URL) must be configured for production host routing.",
    );
  }

  let canonicalOrigin: URL;
  try {
    canonicalOrigin = new URL(configuredOrigin);
  } catch {
    throw new Error(
      "NEXT_PUBLIC_APP_URL must be a valid HTTPS origin for production host routing.",
    );
  }

  if (
    canonicalOrigin.protocol !== "https:" ||
    canonicalOrigin.username ||
    canonicalOrigin.password ||
    canonicalOrigin.pathname !== "/" ||
    canonicalOrigin.search ||
    canonicalOrigin.hash
  ) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL must be an HTTPS origin for production host routing.",
    );
  }

  if (requestUrl.origin === canonicalOrigin.origin) return null;

  // Preserve the requested path/query (including OAuth callback parameters),
  // while never reflecting the untrusted incoming host into the redirect.
  // Assign path/query onto a URL already pinned to the trusted origin.
  // Passing a request path beginning with "//" as a relative URL would make
  // the URL constructor treat it as a new hostname (network-path reference).
  const redirect = new URL(canonicalOrigin.origin);
  redirect.pathname = requestUrl.pathname;
  redirect.search = requestUrl.search;
  return redirect;
}
