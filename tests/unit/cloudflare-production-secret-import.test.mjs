import assert from "node:assert/strict";
import test from "node:test";

import {
  buildProductionSecretPayload,
  PRODUCTION_SUPABASE_REF,
  REQUIRED_SECRETS,
  uploadProductionSecrets,
  WORKER_NAME,
} from "../../scripts/cloudflare/import-production-secrets.mjs";

function jwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.synthetic-test-signature`;
}

function validEnv(overrides = {}) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_REF}.supabase.co`,
    SUPABASE_SERVICE_ROLE_KEY: jwt({
      role: "service_role",
      ref: PRODUCTION_SUPABASE_REF,
    }),
    CRON_SECRET: "synthetic-cron-secret",
    ENGAGEMENT_CRON_SECRET: "synthetic-engagement-secret",
    MARKETING_CRON_SECRET: "synthetic-marketing-secret",
    RESEND_API_KEY: "re_synthetic_test",
    RESEND_WEBHOOK_SECRET: "whsec_synthetic_test",
    RESEND_FROM_EMAIL: "no-reply@example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-synthetic-key",
    ...overrides,
  };
}

test("production import selects only the allowlisted secret bindings", () => {
  const payload = buildProductionSecretPayload(validEnv());

  assert.deepEqual(payload.names.sort(), [...REQUIRED_SECRETS].sort());
  assert.equal(payload.requiredCount, REQUIRED_SECRETS.length);
  assert.equal(payload.optionalCount, 0);
  assert.equal(payload.vapidConfigured, false);
  assert.ok(!payload.names.includes("RESEND_FROM_EMAIL"));
  assert.ok(!payload.names.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY"));
  assert.ok(!JSON.stringify(payload).includes("synthetic-cron-secret"));
});

test("production import accepts optional provider keys but never returns public config as secret", () => {
  const payload = buildProductionSecretPayload(
    validEnv({
      SUPPORT_AI_API_KEY: "synthetic-support-ai-key",
      GEMINI_API_KEY: "synthetic-gemini-key",
      GROQ_API_KEY: "synthetic-groq-key",
      PUSH_CRON_SECRET: "synthetic-push-fallback",
      VAPID_PUBLIC_KEY: "synthetic-public-vapid",
      VAPID_PRIVATE_KEY: "synthetic-private-vapid",
    }),
  );

  assert.ok(payload.names.includes("SUPPORT_AI_API_KEY"));
  assert.ok(payload.names.includes("GEMINI_API_KEY"));
  assert.ok(payload.names.includes("GROQ_API_KEY"));
  assert.ok(payload.names.includes("PUSH_CRON_SECRET"));
  assert.ok(payload.names.includes("VAPID_PRIVATE_KEY"));
  assert.ok(!payload.names.includes("VAPID_PUBLIC_KEY"));
  assert.equal(payload.vapidConfigured, true);
});

test("production import rejects a QA or unrelated Supabase URL", () => {
  assert.throws(
    () =>
      buildProductionSecretPayload(
        validEnv({
          NEXT_PUBLIC_SUPABASE_URL: "https://qa-project.supabase.co",
        }),
      ),
    /not pinned to the İşBul Production Supabase ref/,
  );
});

test("production import rejects a service-role key from a different Supabase project", () => {
  assert.throws(
    () =>
      buildProductionSecretPayload(
        validEnv({
          SUPABASE_SERVICE_ROLE_KEY: jwt({
            role: "service_role",
            ref: "some-other-project",
          }),
        }),
      ),
    /belongs to a different Supabase project ref/,
  );
});

test("production import rejects an anon key in the service-role slot", () => {
  assert.throws(
    () =>
      buildProductionSecretPayload(
        validEnv({
          SUPABASE_SERVICE_ROLE_KEY: jwt({
            role: "anon",
            ref: PRODUCTION_SUPABASE_REF,
          }),
        }),
      ),
    /does not contain the service_role claim/,
  );
});

test("production import rejects an incomplete VAPID key pair", () => {
  assert.throws(
    () =>
      buildProductionSecretPayload(
        validEnv({ VAPID_PRIVATE_KEY: "synthetic-private-vapid" }),
      ),
    /must be supplied together/,
  );
});

test("production import fails closed when any required secret is missing", () => {
  const env = validEnv();
  delete env.RESEND_API_KEY;

  assert.throws(
    () => buildProductionSecretPayload(env),
    /Required Production secrets are missing: RESEND_API_KEY/,
  );
});

test("bulk upload targets only the fixed Production Worker and verifies names", async () => {
  const calls = [];
  const names = [...REQUIRED_SECRETS];
  const fakeRequest = async (path, token, init) => {
    calls.push({ path, token, method: init?.method ?? "GET" });
    if (init?.method === "PATCH") {
      return Object.fromEntries(names.map((name) => [name, { name, type: "secret_text" }]));
    }
    return names.map((name) => ({ name, type: "secret_text" }));
  };

  const uploaded = await uploadProductionSecrets({
    secrets: Object.fromEntries(
      names.map((name) => [name, { name, type: "secret_text", text: "synthetic" }]),
    ),
    token: "synthetic-cloudflare-token",
    fetchSecrets: fakeRequest,
  });

  assert.deepEqual(uploaded.sort(), names.sort());
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.path.includes(`/workers/scripts/${WORKER_NAME}/secrets`)));
  assert.ok(calls.some((call) => call.path.endsWith("/secrets-bulk") && call.method === "PATCH"));
  assert.ok(calls.every((call) => call.token === "synthetic-cloudflare-token"));
});

test("bulk upload rejects a missing Cloudflare API token before making a request", async () => {
  let called = false;
  await assert.rejects(
    uploadProductionSecrets({
      secrets: {},
      token: "",
      fetchSecrets: async () => {
        called = true;
        return [];
      },
    }),
    /CLOUDFLARE_API_TOKEN is required/,
  );
  assert.equal(called, false);
});
