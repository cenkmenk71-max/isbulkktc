import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  isRedirect,
  recorded,
  resetBoundary,
} from "./support/harness";

installBoundaryMocks();

const ADMIN_ID = "00000000-0000-4000-8000-000000000777";
const FACTOR_ID = "00000000-0000-4000-8000-000000000099";

function signedInAdmin(options: {
  assuranceLevelAfterMfa?: "aal1" | "aal2";
  claimsSubject?: string;
} = {}) {
  resetBoundary({
    user: fakeAuthUser({
      id: ADMIN_ID,
      email: "admin@example.invalid",
      email_confirmed_at: "2026-01-01T00:00:00.000Z",
    }),
    assuranceLevel: "aal1",
    ...options,
    tables: {
      profiles: { data: fakeProfileRow({ id: ADMIN_ID }), error: null },
      user_roles: { data: { role: "platform_admin" }, error: null },
    },
    rpcs: {
      has_platform_role: { data: true, error: null },
    },
  });
}

function verificationForm(): FormData {
  const form = new FormData();
  form.set("mode", "enroll");
  form.set("factorId", FACTOR_ID);
  form.set("code", "123456");
  return form;
}

async function verify(): Promise<unknown> {
  const { verifyAdminMfa } = await import("../../src/features/identity/admin-mfa-actions");
  return verifyAdminMfa(
    { status: "idle", message: "idle" },
    verificationForm(),
  );
}

test("successful admin MFA challenge is accepted only after getClaims returns signed AAL2 for the same user", async () => {
  signedInAdmin();

  await assert.rejects(verify, (error: unknown) => isRedirect(error));

  assert.equal(recorded.redirects.length, 1);
  assert.ok(recorded.redirects[0]?.endsWith("/admin/packages"));

  const challengeIndex = recorded.supabase.findIndex(
    (call) => call.kind === "auth" && call.method === "mfa.challengeAndVerify",
  );
  const claimsIndex = recorded.supabase.findIndex(
    (call) => call.kind === "auth" && call.method === "getClaims",
  );
  assert.ok(challengeIndex >= 0, "the MFA challenge must be verified");
  assert.ok(
    claimsIndex > challengeIndex,
    "signed assurance claims must be re-read after challenge verification",
  );
});

test("admin MFA challenge fails closed when the refreshed signed claims remain AAL1", async () => {
  signedInAdmin({ assuranceLevelAfterMfa: "aal1" });

  const result = await verify();

  assert.deepEqual(result, {
    status: "error",
    message: "verifyFailed",
  });
  assert.deepEqual(recorded.redirects, []);
});

test("admin MFA challenge fails closed when the refreshed claim subject does not match the admin", async () => {
  signedInAdmin({ claimsSubject: "00000000-0000-4000-8000-000000000888" });

  const result = await verify();

  assert.deepEqual(result, {
    status: "error",
    message: "verifyFailed",
  });
  assert.deepEqual(recorded.redirects, []);
});
