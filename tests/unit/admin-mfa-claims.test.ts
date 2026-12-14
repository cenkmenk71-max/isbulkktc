import assert from "node:assert/strict";
import test from "node:test";

import { hasVerifiedAal2Claim } from "../../src/server/auth/assurance-claims";

const USER_ID = "00000000-0000-4000-8000-000000000001";

test("accepts AAL2 only when the verified claim subject matches the current user", () => {
  assert.equal(
    hasVerifiedAal2Claim({ sub: USER_ID, aal: "aal2" }, USER_ID),
    true,
  );
});

test("does not treat AAL1 as an MFA-verified session", () => {
  assert.equal(
    hasVerifiedAal2Claim({ sub: USER_ID, aal: "aal1" }, USER_ID),
    false,
  );
});

test("fails closed when the verified claims are missing or malformed", () => {
  assert.equal(hasVerifiedAal2Claim(null, USER_ID), false);
  assert.equal(hasVerifiedAal2Claim(undefined, USER_ID), false);
  assert.equal(hasVerifiedAal2Claim("aal2", USER_ID), false);
  assert.equal(hasVerifiedAal2Claim({ aal: "aal2" }, USER_ID), false);
});

test("does not accept AAL2 claims belonging to a different user", () => {
  assert.equal(
    hasVerifiedAal2Claim(
      { sub: "00000000-0000-4000-8000-000000000099", aal: "aal2" },
      USER_ID,
    ),
    false,
  );
});

test("MFA completion verifies the refreshed signed claims for the same admin", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../src/features/identity/admin-mfa-actions.ts", import.meta.url),
    "utf8",
  );
  const start = source.indexOf("export async function verifyAdminMfa");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "admin MFA verification action must exist");
  const functionSource = source.slice(start, end);

  assert.match(functionSource, /supabase\.auth\.getClaims\(\)/);
  assert.match(functionSource, /hasVerifiedAal2Claim\(claimsData\?\.claims, user\.id\)/);
  assert.doesNotMatch(functionSource, /getAuthenticatorAssuranceLevel\(/);
});

test("admin MFA gate reads signature-verified claims instead of local assurance state", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../src/server/dal/user.ts", import.meta.url),
    "utf8",
  );
  const start = source.indexOf("export async function getPlatformAdminMfaStatus");
  assert.ok(start >= 0, "admin MFA status function must exist");
  const nextExport = source.indexOf("\nexport ", start + 1);
  const functionSource = source.slice(
    start,
    nextExport >= 0 ? nextExport : source.length,
  );

  assert.match(functionSource, /supabase\.auth\.getClaims\(\)/);
  assert.match(functionSource, /hasVerifiedAal2Claim\(/);
  assert.doesNotMatch(
    functionSource,
    /getAuthenticatorAssuranceLevel\(/,
    "do not use the session-backed AAL helper on the server",
  );
});
