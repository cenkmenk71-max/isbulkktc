import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_MARKETING_FROM,
  isMarketingConsentReleaseEnabled,
  isMarketingSenderConfigured,
} from "../../src/server/email/marketing-readiness-core.ts";

test("the production marketing sender has a monitored built-in fallback", () => {
  assert.match(DEFAULT_MARKETING_FROM, /info@isbulkktc\.com/);
  assert.equal(isMarketingSenderConfigured({}), true);
  assert.equal(isMarketingSenderConfigured({ EMAIL_FROM: "" }), true);
  assert.equal(isMarketingSenderConfigured({ RESEND_FROM_EMAIL: "   " }), true);
});

test("an explicit RESEND_FROM_EMAIL override remains supported", () => {
  assert.equal(
    isMarketingSenderConfigured({ RESEND_FROM_EMAIL: " team@example.com " }),
    true,
  );
});

test("campaign release requires the exact explicit true flag", () => {
  assert.equal(
    isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: "true" }),
    true,
  );
  for (const value of [undefined, "", "TRUE", "1", "false"]) {
    assert.equal(
      isMarketingConsentReleaseEnabled({ MARKETING_CAMPAIGN_CONSENT_READY: value }),
      false,
      String(value),
    );
  }
});
