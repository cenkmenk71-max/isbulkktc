import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  recorded,
  resetBoundary,
  type FakeSupabaseScript,
} from "./support/harness";

installBoundaryMocks();

const ADMIN_ID = "00000000-0000-4000-8000-000000000777";

function signedInAdmin(
  assuranceLevel: "aal1" | "aal2" = "aal2",
  serviceScript: FakeSupabaseScript = {
    tables: {
      email_engagement_optouts: { data: null, error: null },
    },
  },
) {
  resetBoundary(
    {
      user: fakeAuthUser({
        id: ADMIN_ID,
        email: "admin@example.invalid",
        email_confirmed_at: "2026-01-01T00:00:00.000Z",
      }),
      assuranceLevel,
      tables: {
        profiles: { data: fakeProfileRow({ id: ADMIN_ID }), error: null },
        user_roles: { data: { role: "platform_admin" }, error: null },
      },
      rpcs: {
        has_platform_role: { data: true, error: null },
      },
    },
    serviceScript,
  );
}

function hasSuppressionRead(): boolean {
  return recorded.supabase.some(
    (call) => call.kind === "from" && call.table === "email_engagement_optouts",
  );
}

test("arbitrary administrator bulk-send requests are refused before suppression or mail access", async () => {
  signedInAdmin();

  const { sendOutreachEmails } = await import("../../src/features/admin/outreach-actions");
  const result = await sendOutreachEmails({
    recipients: [{ email: "external@example.invalid" }],
    testMode: false,
  });

  assert.equal(result.success, false);
  assert.equal(result.summary.sent, 0);
  assert.equal(result.summary.errors, 1);
  assert.equal(hasSuppressionRead(), false);
  assert.deepEqual(recorded.marketingMail, []);
});

test("client-supplied test recipient cannot redirect the administrator self-test", async () => {
  signedInAdmin();

  const { sendOutreachEmails } = await import("../../src/features/admin/outreach-actions");
  const result = await sendOutreachEmails({
    recipients: [],
    testMode: true,
    testEmail: "attacker-controlled@example.invalid",
  });

  assert.equal(result.success, false);
  assert.match(result.results[0]?.message ?? "", /restricted to the signed-in administrator/);
  assert.equal(hasSuppressionRead(), false);
  assert.deepEqual(recorded.marketingMail, []);
});

test("AAL1 administrator cannot trigger even a self-test", async () => {
  signedInAdmin("aal1");

  const { sendOutreachEmails } = await import("../../src/features/admin/outreach-actions");
  const result = await sendOutreachEmails({ recipients: [], testMode: true });

  assert.equal(result.success, false);
  assert.match(result.results[0]?.message ?? "", /MFA verification is required/);
  assert.equal(hasSuppressionRead(), false);
  assert.deepEqual(recorded.marketingMail, []);
});

test("suppression lookup errors fail closed and never call the mail provider", async () => {
  signedInAdmin("aal2", {
    tables: {
      email_engagement_optouts: {
        data: null,
        error: { code: "SIMULATED_DATABASE_UNAVAILABLE", message: "test-only failure" },
      },
    },
  });

  const previousSecret = process.env.ENGAGEMENT_UNSUBSCRIBE_SECRET;
  process.env.ENGAGEMENT_UNSUBSCRIBE_SECRET = "test-only-unsubscribe-signing-secret-2026";
  try {
    const { sendOutreachEmails } = await import("../../src/features/admin/outreach-actions");
    const result = await sendOutreachEmails({ recipients: [], testMode: true });

    assert.equal(result.success, false);
    assert.match(result.results[0]?.message ?? "", /suppression status could not be verified/);
    assert.equal(hasSuppressionRead(), true);
    assert.deepEqual(recorded.marketingMail, []);
  } finally {
    if (previousSecret === undefined) {
      delete process.env.ENGAGEMENT_UNSUBSCRIBE_SECRET;
    } else {
      process.env.ENGAGEMENT_UNSUBSCRIBE_SECRET = previousSecret;
    }
  }
});


  const { sendOutreachEmails } = await import("../../src/features/admin/outreach-actions");
  const result = await sendOutreachEmails({ recipients: [], testMode: true });

  assert.equal(result.success, false);
  assert.match(result.results[0]?.message ?? "", /suppression status could not be verified/);
  assert.equal(hasSuppressionRead(), true);
  assert.deepEqual(recorded.marketingMail, []);
});
