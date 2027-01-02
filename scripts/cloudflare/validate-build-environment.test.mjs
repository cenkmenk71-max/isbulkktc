import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(
  new URL("./validate-build-environment.mjs", import.meta.url),
);

const QA_SUPABASE_URL = "https://ihvbtzadkvchgafzaoqm.supabase.co";
const QA_APP_URL = "https://isbulkktc-qa.muhammedali-kahraman.workers.dev";
const PRODUCTION_SUPABASE_URL = "https://uwmhquvzbilbfzdrlxmb.supabase.co";
const PRODUCTION_APP_URL = "https://isbulkktc.com";
const LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
const LOCAL_PREVIEW_URL = "http://127.0.0.1:4173";

const stagingForbiddenSecrets = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "NOTIFICATION_CRON_SECRET",
  "CANDIDATE_JOB_ANNOUNCEMENTS_CRON_SECRET",
  "PUSH_CRON_SECRET",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "ENGAGEMENT_CRON_SECRET",
  "MARKETING_CRON_SECRET",
  "ENGAGEMENT_UNSUBSCRIBE_SECRET",
  "SUPPORT_AI_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "VAPID_PRIVATE_KEY",
  "META_WHATSAPP_ACCESS_TOKEN",
  "META_WHATSAPP_APP_SECRET",
  "META_WHATSAPP_VERIFY_TOKEN",
];

function run(overrides) {
  const result = spawnSync(process.execPath, [scriptPath], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "",
      SYSTEMROOT: process.env.SYSTEMROOT ?? "",
      BUILD_ENVIRONMENT: "staging",
      NEXT_PUBLIC_SUPABASE_URL: QA_SUPABASE_URL,
      APP_URL: QA_APP_URL,
      NEXT_PUBLIC_APP_URL: QA_APP_URL,
      ...overrides,
    },
    timeout: 5_000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  return result;
}

test("remote QA build accepts only its exact Supabase and workers.dev origins", () => {
  const result = run({});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /QA target and Production-secret boundary verified/);
});

test("remote QA build rejects every Production-only credential class", () => {
  for (const name of stagingForbiddenSecrets) {
    const result = run({ [name]: "must-not-enter-qa" });
    assert.equal(result.status, 1, `${name}: ${result.stdout} ${result.stderr}`);
    assert.match(result.stderr, new RegExp(name));
  }
});

test("remote QA build rejects Production Supabase and app origins", () => {
  const wrongDatabase = run({ NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL });
  assert.equal(wrongDatabase.status, 1);
  assert.match(wrongDatabase.stderr, /isolated QA Supabase project/);

  const wrongApp = run({
    APP_URL: PRODUCTION_APP_URL,
    NEXT_PUBLIC_APP_URL: PRODUCTION_APP_URL,
  });
  assert.equal(wrongApp.status, 1);
  assert.match(wrongApp.stderr, /APP_URL must target/);
});

test("local Worker audit accepts only the local Supabase service key and generated push test keys", () => {
  const result = run({
    NEXT_PUBLIC_SUPABASE_URL: LOCAL_SUPABASE_URL,
    APP_URL: LOCAL_PREVIEW_URL,
    NEXT_PUBLIC_APP_URL: LOCAL_PREVIEW_URL,
    ISBULKKTC_CLOUDFLARE_AUDIT: "1",
    SUPABASE_SERVICE_ROLE_KEY: "local-supabase-service-role",
    PUSH_CRON_SECRET: "ephemeral-local-push-secret",
    VAPID_PRIVATE_KEY: "ephemeral-local-vapid-private-key",
    ISBULKKTC_CLOUDFLARE_E2E: "1",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Isolated local Worker audit target/);
});

test("local Worker audit rejects provider and Production credentials", () => {
  for (const name of stagingForbiddenSecrets.filter(name =>
    !["SUPABASE_SERVICE_ROLE_KEY", "PUSH_CRON_SECRET", "VAPID_PRIVATE_KEY"].includes(name),
  )) {
    const result = run({
      NEXT_PUBLIC_SUPABASE_URL: LOCAL_SUPABASE_URL,
      APP_URL: LOCAL_PREVIEW_URL,
      NEXT_PUBLIC_APP_URL: LOCAL_PREVIEW_URL,
      ISBULKKTC_CLOUDFLARE_AUDIT: "1",
      [name]: "must-not-enter-local-audit",
    });
    assert.equal(result.status, 1, `${name}: ${result.stdout} ${result.stderr}`);
  }
});

test("local Supabase cannot be used without the explicit local audit flag", () => {
  const result = run({
    NEXT_PUBLIC_SUPABASE_URL: LOCAL_SUPABASE_URL,
    APP_URL: LOCAL_PREVIEW_URL,
    NEXT_PUBLIC_APP_URL: LOCAL_PREVIEW_URL,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ISBULKKTC_CLOUDFLARE_AUDIT=1/);
});

test("Production build accepts only the exact Production project and application origins", () => {
  const result = run({
    BUILD_ENVIRONMENT: "production",
    NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL,
    APP_URL: PRODUCTION_APP_URL,
    NEXT_PUBLIC_APP_URL: PRODUCTION_APP_URL,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Production build target verified/);

  const qaTarget = run({
    BUILD_ENVIRONMENT: "production",
    NEXT_PUBLIC_SUPABASE_URL: QA_SUPABASE_URL,
    APP_URL: QA_APP_URL,
    NEXT_PUBLIC_APP_URL: QA_APP_URL,
  });
  assert.equal(qaTarget.status, 1);
  assert.match(qaTarget.stderr, /NEXT_PUBLIC_SUPABASE_URL must target/);
});

test("Production build rejects local audit mode and E2E overrides", () => {
  for (const overrides of [
    { ISBULKKTC_CLOUDFLARE_AUDIT: "1" },
    { ISBULKKTC_CLOUDFLARE_E2E: "1" },
  ]) {
    const result = run({
      BUILD_ENVIRONMENT: "production",
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL,
      APP_URL: PRODUCTION_APP_URL,
      NEXT_PUBLIC_APP_URL: PRODUCTION_APP_URL,
      ...overrides,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /local audit flags/);
  }
});
