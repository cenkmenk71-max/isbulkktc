import assert from "node:assert/strict";
import test from "node:test";

import {
  createScheduledHandler,
  type CronExecutionContext,
  type CronRuntimeEnv,
  type InternalFetchHandler,
} from "../../worker/cron";

type TestEnv = CronRuntimeEnv & {
  APP_URL: string;
  CRON_SECRET?: string;
  NOTIFICATION_CRON_SECRET?: string;
  PUSH_CRON_SECRET?: string;
};

type TestContext = CronExecutionContext;

function makeHarness(
  responseForPath: (path: string) => Response = () => new Response(null, { status: 200 }),
) {
  const calls: Array<{
    path: string;
    method: string;
    authorization: string | null;
  }> = [];
  const waitUntilPromises: Promise<unknown>[] = [];

  const handler: InternalFetchHandler<TestEnv, TestContext> = {
    async fetch(request) {
      const url = new URL(request.url);
      calls.push({
        path: url.pathname,
        method: request.method,
        authorization: request.headers.get("authorization"),
      });
      return responseForPath(url.pathname);
    },
  };

  const scheduled = createScheduledHandler(handler);
  const ctx: TestContext = {
    waitUntil(promise) {
      waitUntilPromises.push(promise);
    },
  };

  return { calls, waitUntilPromises, scheduled, ctx };
}

test("production schedule invokes both existing cron routes through the Worker handler", async () => {
  const harness = makeHarness();
  const env: TestEnv = {
    APP_URL: "https://isbulkktc.com",
    CRON_SECRET: "shared-cron-secret",
  };

  await harness.scheduled(
    { cron: "*/5 * * * *", scheduledTime: 1_798_655_400_000 },
    env,
    harness.ctx,
  );

  assert.equal(harness.waitUntilPromises.length, 1);
  await harness.waitUntilPromises[0];

  assert.deepEqual(harness.calls, [
    {
      path: "/api/push/dispatch",
      method: "POST",
      authorization: "Bearer shared-cron-secret",
    },
    {
      path: "/api/cron/send-application-notifications",
      method: "POST",
      authorization: "Bearer shared-cron-secret",
    },
  ]);
});

test("separate push and notification cron secrets remain supported", async () => {
  const harness = makeHarness();
  const env: TestEnv = {
    APP_URL: "https://isbulkktc.com",
    PUSH_CRON_SECRET: "push-only-secret",
    NOTIFICATION_CRON_SECRET: "notification-only-secret",
  };

  await harness.scheduled(
    { cron: "*/5 * * * *", scheduledTime: 1_798_655_400_000 },
    env,
    harness.ctx,
  );
  await harness.waitUntilPromises[0];

  assert.deepEqual(
    harness.calls.map((call) => call.authorization),
    ["Bearer push-only-secret", "Bearer notification-only-secret"],
  );
});

test("scheduled dispatch fails closed when an endpoint has no bearer secret", async () => {
  const harness = makeHarness();
  const env: TestEnv = { APP_URL: "https://isbulkktc.com" };

  await harness.scheduled(
    { cron: "*/5 * * * *", scheduledTime: 1_798_655_400_000 },
    env,
    harness.ctx,
  );

  assert.equal(harness.calls.length, 0);
  await assert.rejects(
    harness.waitUntilPromises[0],
    /Cloudflare scheduled dispatch failed for:/,
  );
});

test("scheduled dispatch rejects non-HTTPS and non-origin APP_URL values", async () => {
  const harness = makeHarness();
  const env: TestEnv = {
    APP_URL: "http://isbulkktc.com/api",
    CRON_SECRET: "shared-cron-secret",
  };

  await assert.rejects(
    harness.scheduled(
      { cron: "*/5 * * * *", scheduledTime: 1_798_655_400_000 },
      env,
      harness.ctx,
    ),
    /requires an HTTPS origin/,
  );
  assert.equal(harness.waitUntilPromises.length, 0);
  assert.equal(harness.calls.length, 0);
});

test("a failed internal cron route is surfaced after both dispatches settle", async () => {
  const harness = makeHarness((path) =>
    path === "/api/push/dispatch"
      ? new Response(null, { status: 503 })
      : new Response(null, { status: 200 }),
  );
  const env: TestEnv = {
    APP_URL: "https://isbulkktc.com",
    CRON_SECRET: "shared-cron-secret",
  };

  await harness.scheduled(
    { cron: "*/5 * * * *", scheduledTime: 1_798_655_400_000 },
    env,
    harness.ctx,
  );

  await assert.rejects(
    harness.waitUntilPromises[0],
    /\/api\/push\/dispatch/,
  );
  assert.equal(harness.calls.length, 2);
});
