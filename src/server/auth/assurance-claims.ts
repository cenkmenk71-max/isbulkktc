/**
 * Read the MFA assurance level only from claims already signature-verified
 * by supabase.auth.getClaims(). A mismatched subject must never satisfy the
 * admin MFA gate.
 */
export function hasVerifiedAal2Claim(
  claims: unknown,
  expectedUserId: string,
): boolean {
  if (typeof claims !== "object" || claims === null) return false;

  const verifiedClaims = claims as {
    sub?: unknown;
    aal?: unknown;
  };

  return (
    verifiedClaims.sub === expectedUserId &&
    verifiedClaims.aal === "aal2"
  );
}
