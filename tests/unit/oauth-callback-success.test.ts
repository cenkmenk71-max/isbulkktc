import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSource = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

/**
 * The OAuth callback must never turn a *successful* sign-in into the failure
 * page. `exchangeCodeForSession` writes the auth cookies, so from that point on
 * the user is signed in; only the code/verifier exchange itself may fail.
 *
 * The bug this pins: after the exchange the handler still returned the failure
 * path when the profile-locale write or the user lookup did not go exactly to
 * plan. The session was already live, so the user was signed in *and* shown
 * "social sign-in could not be completed" and left on the login screen instead
 * of the dashboard.
 */
test("the OAuth callback never fails a request that already has a session", () => {
  const source = readSource("src/app/[locale]/auth/callback/route.ts");

  const exchangeIndex = source.indexOf("exchangeCodeForSession(");
  assert.ok(exchangeIndex > -1, "the callback must exchange the auth code");

  const afterExchange = source.slice(exchangeIndex);

  // The first failure exit is only for an exchange error with no live
  // session. The other two exits are deliberate security failures: if the
  // server-authoritative account mode cannot be persisted, the new session is
  // revoked before the callback sends the visitor to login.
  const failureNeedle = "new URL(failurePath, appBaseUrl)";
  const failureIndexes: number[] = [];
  let failureIndex = afterExchange.indexOf(failureNeedle);
  while (failureIndex !== -1) {
    failureIndexes.push(failureIndex);
    failureIndex = afterExchange.indexOf(failureNeedle, failureIndex + failureNeedle.length);
  }
  assert.equal(
    failureIndexes.length,
    3,
    "one no-session exchange failure and two fail-closed account-mode persistence exits are expected",
  );

  const sessionCheckIndex = afterExchange.indexOf(
    "await supabase.auth.getUser()",
  );
  assert.ok(
    sessionCheckIndex > -1 && sessionCheckIndex < failureIndexes[0],
    "the exchange failure redirect must follow a session check",
  );

  for (const failureIndex of failureIndexes.slice(1)) {
    const signOutIndex = afterExchange.lastIndexOf(
      "await supabase.auth.signOut()",
      failureIndex,
    );
    assert.ok(
      signOutIndex > -1,
      "an account-mode persistence failure must revoke the session before redirecting",
    );
  }

  // Success exits use the persisted, server-verified account audience, never
  // the unvalidated URL choice after authentication.
  assert.ok(
    afterExchange.includes("resolveAuthDestination(effectiveAudience, locale)"),
    "the callback must end on the persisted account-mode destination",
  );
});

test("post-session side effects are logged, not surfaced as failures", () => {
  const source = readSource("src/app/[locale]/auth/callback/route.ts");

  // The locale metadata write and the profile-locale update stay best-effort.
  assert.match(source, /OAuth profile locale could not be stored in user metadata/);
  assert.match(source, /New OAuth profile locale could not be stored/);
  assert.match(source, /OAuth profile auto-fill could not be applied/);

  // The profile-locale update must not depend on a SELECT that RLS can hide.
  assert.doesNotMatch(
    source,
    /\.update\(\{ locale: intent\.locale \}\)\s*\n?\s*\.eq\("id", user\.id\)\s*\n?\s*\.select\(/,
    "the locale update must not require a follow-up SELECT",
  );
});
