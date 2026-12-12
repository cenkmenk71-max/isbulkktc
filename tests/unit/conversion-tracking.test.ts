import assert from "node:assert/strict";
import test from "node:test";

import {
  configureConversionTracking,
  flushPendingConversions,
  isConversionTrackingEnabled,
  resetConversionTracking,
  trackConversion,
} from "../../src/lib/analytics/conversion";

type GtagCall = unknown[];

/** Installs a fake `window` with a capturing `gtag`, and removes it after. */
function withFakeWindow(run: (calls: GtagCall[]) => void): void {
  const calls: GtagCall[] = [];
  const original = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    gtag: (...args: GtagCall) => calls.push(args),
  };
  try {
    run(calls);
  } finally {
    if (original === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = original;
    }
  }
}

test("a conversion is a no-op until analytics consent is granted", () => {
  resetConversionTracking();
  assert.equal(isConversionTrackingEnabled(), false);

  withFakeWindow((calls) => {
    assert.equal(trackConversion("sign_up", { method: "email" }), false);
    assert.equal(calls.length, 0);
  });
});

test("a granted conversion reaches gtag with its name and params", () => {
  withFakeWindow((calls) => {
    configureConversionTracking({ analyticsConsent: true });
    assert.equal(trackConversion("apply_to_job", { job_id: "job-1" }), true);

    assert.deepEqual(calls, [
      ["event", "apply_to_job", { job_id: "job-1" }],
    ]);
  });
  resetConversionTracking();
});

test("a conversion is queued until the GA bootstrap defines gtag", () => {
  const original = (globalThis as { window?: unknown }).window;
  const calls: GtagCall[] = [];
  const fakeWindow: { gtag?: (...args: GtagCall) => void } = {};
  (globalThis as { window?: unknown }).window = fakeWindow;
  try {
    configureConversionTracking({ analyticsConsent: true });
    assert.equal(trackConversion("company_registered"), true);
    fakeWindow.gtag = (...args: GtagCall) => calls.push(args);
    flushPendingConversions();
    assert.deepEqual(calls, [["event", "company_registered", {}]]);
    // A second flush cannot duplicate the event.
    flushPendingConversions();
    assert.equal(calls.length, 1);
  } finally {
    if (original === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = original;
    }
    resetConversionTracking();
  }
});

test("withdrawing consent stops conversions and clears queued events", () => {
  const original = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {};
  try {
    configureConversionTracking({ analyticsConsent: true });
    trackConversion("sales_lead");
    configureConversionTracking({ analyticsConsent: false });
    const calls: GtagCall[] = [];
    (globalThis as { window?: unknown }).window = {
      gtag: (...args: GtagCall) => calls.push(args),
    };
    flushPendingConversions();
    assert.equal(trackConversion("sales_lead"), false);
    assert.equal(calls.length, 0);
  } finally {
    if (original === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = original;
    }
    resetConversionTracking();
  }
});

test("an absent gtag is tolerated rather than thrown", () => {
  const original = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {};
  try {
    configureConversionTracking({ analyticsConsent: true });
    assert.doesNotThrow(() => trackConversion("company_registered"));
  } finally {
    if (original === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = original;
    }
    resetConversionTracking();
  }
});
