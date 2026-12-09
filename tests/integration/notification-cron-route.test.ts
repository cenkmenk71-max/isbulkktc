import assert from "node:assert/strict";
import test from "node:test";

const route = () => import("@/app/api/cron/send-application-notifications/route");
const CRON_SECRET = "integration-notification-cron-secret";
const SERVICE_KEY = "integration-service-role-key";

function request(authorization?: string): Request {
  return new Request("https://isbulkktc.test/api/cron/send-application-notifications", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

function withEnv(vars: Record<string, string | undefined>): () => void {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function runWithSecret(
  envName: "CRON_SECRET" | "NOTIFICATION_CRON_SECRET",
) {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let requestAuthorization = "";
  globalThis.fetch = (async (input, init) => {
    requestedUrl = String(input);
    requestAuthorization = new Headers(init?.headers).get("authorization") ?? "";
    return Response.json({ claimed: 2, sent: 2, failed: 0 });
  }) as typeof fetch;

  const restore = withEnv({
    CRON_SECRET: envName === "CRON_SECRET" ? CRON_SECRET : undefined,
    NOTIFICATION_CRON_SECRET:
      envName === "NOTIFICATION_CRON_SECRET" ? CRON_SECRET : undefined,
    NEXT_PUBLIC_SUPABASE_URL: "https://uwmhquvzbilbfzdrlxmb.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  });

  try {
    const { POST } = await route();
    const response = await POST(request(`Bearer ${CRON_SECRET}`));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      message: "Application notifications dispatched",
      claimed: 2,
      sent: 2,
      failed: 0,
    });
    assert.equal(
      requestedUrl,
      "https://uwmhquvzbilbfzdrlxmb.supabase.co/functions/v1/send-application-notifications",
    );
    assert.equal(requestAuthorization, `Bearer ${SERVICE_KEY}`);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
}

test("Vercel CRON_SECRET authorizes notification email dispatch", async () => {
  await runWithSecret("CRON_SECRET");
});

test("the legacy notification secret remains a fallback", async () => {
  await runWithSecret("NOTIFICATION_CRON_SECRET");
});

test("an unauthenticated request is rejected before the Edge Function is called", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return Response.json({ claimed: 0, sent: 0, failed: 0 });
  }) as typeof fetch;
  const restore = withEnv({
    CRON_SECRET: undefined,
    NOTIFICATION_CRON_SECRET: undefined,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
  });

  try {
    const { POST } = await route();
    const response = await POST(request());
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});
