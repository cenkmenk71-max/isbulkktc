import assert from "node:assert/strict";
import test from "node:test";

import { shouldRetryLighthouseFailure } from "./lighthouse-retry-policy.mjs";

test("a failed Lighthouse NO_NAVSTART trace is eligible for a bounded retry", () => {
  assert.equal(
    shouldRetryLighthouseFailure(
      1,
      "Runtime error encountered: trace recording failed (NO_NAVSTART)",
    ),
    true,
  );
});

test("successful Lighthouse runs are never retried", () => {
  assert.equal(
    shouldRetryLighthouseFailure(
      0,
      "A later diagnostic mentioned NO_NAVSTART but the run exited successfully",
    ),
    false,
  );
});

test("unrelated Lighthouse failures remain hard failures", () => {
  assert.equal(
    shouldRetryLighthouseFailure(1, "Lighthouse assertion failed: performance score below threshold"),
    false,
  );
});

test("signalled Lighthouse processes are not retried as trace flakiness", () => {
  assert.equal(
    shouldRetryLighthouseFailure(1, "NO_NAVSTART", "SIGTERM"),
    false,
  );
});

test("the retry policy does not retry when Lighthouse output is missing", () => {
  assert.equal(shouldRetryLighthouseFailure(1, ""), false);
});
