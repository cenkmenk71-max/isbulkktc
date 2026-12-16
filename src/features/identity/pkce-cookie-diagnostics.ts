/**
 * Inspects cookie *names* only. PKCE verifier values are secrets and must never
 * be copied into application logs or diagnostics.
 */
function hasCookieValueOrChunk(
  cookieNames: readonly string[],
  baseName: string,
): boolean {
  return cookieNames.some((name) => {
    if (name === baseName) return true;
    if (!name.startsWith(`${baseName}.`)) return false;
    return /^\d+$/.test(name.slice(baseName.length + 1));
  });
}

export function inspectPkceVerifierCookies(
  cookieNames: readonly string[],
  storageKey: string,
  flowId: string | undefined,
): {
  hasFlowVerifierCookie: boolean | null;
  hasLegacyVerifierCookie: boolean;
} {
  return {
    hasFlowVerifierCookie: flowId
      ? hasCookieValueOrChunk(
          cookieNames,
          `${storageKey}-flow-${flowId}-code-verifier`,
        )
      : null,
    hasLegacyVerifierCookie: hasCookieValueOrChunk(
      cookieNames,
      `${storageKey}-code-verifier`,
    ),
  };
}


/**
 * Checks the request cookie values for the exact flow verifier without exposing
 * or logging the verifier. Supabase may split a large cookie into numbered
 * chunks; any non-empty matching chunk is evidence that the flow was started
 * in this browser context.
 */
export function hasPkceFlowVerifierCookie(
  cookies: readonly { name: string; value: string }[],
  storageKey: string,
  flowId: string | undefined,
): boolean {
  if (!flowId) return false;
  const baseName = storageKey + "-flow-" + flowId + "-code-verifier";
  return cookies.some(({ name, value }) => {
    const matches =
      name === baseName ||
      (name.startsWith(baseName + ".") &&
        /^\d+$/.test(name.slice(baseName.length + 1)));
    return matches && value.length > 0;
  });
}
