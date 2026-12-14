import assert from "node:assert/strict";
import test from "node:test";

import { getMarketingEmailReadiness } from "../../src/server/email/marketing-readiness";
import {
  DEFAULT_MARKETING_FROM,
  isMarketingConsentReleaseEnabled,
  isMarketingSenderConfigured,
} from "../../src/server/email/marketing-readiness-core.ts";

const validProductionEnv = {
  RESEND_API_KEY: "re_12345678901234567890",
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://isbulkktc.com",
};

test("marketing readiness mirrors the real production mailer prerequisites", () => {
  const result = getMarketingEmailReadiness(validProductionEnv);
  assert.equal(result.ready, true);
  assert.deepEqual(result.checks, {
    resendApiKey: true,
    productionEnvironment: true,
    appBaseUrl: true,
    unsubscribeSigning: true,
  });
});

test("marketing readiness rejects missing or malformed Resend keys", () => {
  const missing = getMarketingEmailReadiness({ ...validProductionEnv, RESEND_API_KEY: undefined });
  assert.equal(missing.ready, false);
  assert.equal(missing.checks.resendApiKey, false);
  assert.equal(missing.checks.unsubscribeSigning, false);

  const malformed = getMarketingEmailReadiness({
    ...validProductionEnv,
    RESEND_API_KEY: "not-a-resend-key",
    ENGAGEMENT_UNSUBSCRIBE_SECRET: "a-valid-independent-signing-secret",
  });
  assert.equal(malformed.ready, false);
  assert.equal(malformed.checks.resendApiKey, false);
  assert.equal(malformed.checks.unsubscribeSigning, true);
});

test("marketing readiness rejects development and preview environments", () => {
  for (const env of [
    { ...validProductionEnv, NODE_ENV: "development" },
    { ...validProductionEnv, VERCEL_ENV: "preview" },
    { ...validProductionEnv, VERCEL_ENV: "" },
  ]) {
    const result = getMarketingEmailReadiness(env);
    assert.equal(result.checks.productionEnvironment, false);
    assert.equal(result.ready, false);
  }
});

test("marketing readiness requires a public HTTPS origin without path or credentials", () => {
  for (const origin of [
    undefined,
    "http://isbulkktc.com",
    "https://user:pass@isbulkktc.com",
    "https://isbulkktc.com/admin",
    "https://isbulkktc.com?preview=1",
  ]) {
    const result = getMarketingEmailReadiness({ ...validProductionEnv, NEXT_PUBLIC_APP_URL: origin });
    assert.equal(result.checks.appBaseUrl, false, String(origin));
    assert.equal(result.ready, false, String(origin));
  }
});

test("marketing readiness accepts APP_URL as the configured origin fallback", () => {
  const result = getMarketingEmailReadiness({
    RESEND_API_KEY: validProductionEnv.RESEND_API_KEY,
    NODE_ENV: "production",
    APP_URL: "https://isbulkktc.com",
  });
  assert.equal(result.checks.appBaseUrl, true);
  assert.equal(result.ready, true);
});

test("marketing readiness requires a sufficiently long unsubscribe signing key", () => {
  const result = getMarketingEmailReadiness({
    ...validProductionEnv,
    RESEND_API_KEY: "re_abcd",
    ENGAGEMENT_UNSUBSCRIBE_SECRET: undefined,
  });
  assert.equal(result.checks.resendApiKey, true);
  assert.equal(result.checks.unsubscribeSigning, false);
  assert.equal(result.ready, false);
});


test("marketing sender readiness accepts the built-in info mailbox without EMAIL_FROM", () => {
  assert.match(DEFAULT_MARKETING_FROM, /info@isbulkktc\\.com/);
  assert.equal(isMarketingSenderConfigured({}), true);
  assert.equal(isMarketingSenderConfigured({ EMAIL_FROM: "" }), true);
  assert.equal(isMarketingSenderConfigured({ RESEND_FROM_EMAIL: " " }), true);
  assert.equal(isMarketingSenderConfigured({ RESEND_FROM_EMAIL: " team@example.com " }), true);
});

test("campaign consent release requires the exact explicit true flag", () => {
  assert.equal(isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: "true" }), true);
  assert.equal(isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: "TRUE" }), false);
  assert.equal(isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: "1" }), false);
  assert.equal(isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: "false" }), false);
  assert.equal(isMarketingConsentReleaseEnabled({}), false);
});
