import assert from "node:assert/strict";
import test from "node:test";

import { installBoundaryMocks } from "./support/harness";

installBoundaryMocks();

const route = () => import("@/app/api/cron/send-application-notifications/route");
const CRON_SECRET = "integration-notification-cron-secret";
const SERVICE_KEY = "integration-service-role-key";
const RESEND_API_KEY = "integration-resend-api-key";
const FROM_EMAIL = "İşBul KKTC <info@isbulkktc.com>";
const APP_URL = "https://isbulkktc.com";

function request(method: "GET" | "POST", authorization?: string): Request {
  return new Request("https://isbulkktc.test/api/cron/send-application-notifications", {
    method,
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
  method: "GET" | "POST",
  sharedSecret?: string,
) {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let requestHeaders = new Headers();
  globalThis.fetch = (async (input, init) => {
    requestedUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    return Response.json({
      claimed: 2, sent: 2, failed: 0,
      employer_sent: 1,
      employer_accepted_application_ids: ["application-1"],
      direct_claimed: 1, direct_sent: 1, direct_failed: 0,
      direct_accepted_application_ids: ["application-2"],
      whatsapp_configured: false,
      whatsapp_claimed: 0,
      whatsapp_sent: 0,
      whatsapp_failed: 0,
      whatsapp_accepted_application_ids: [],
    });
  }) as typeof fetch;

  const restore = withEnv({
    CRON_SECRET:
      envName === "CRON_SECRET" ? CRON_SECRET : sharedSecret,
    NOTIFICATION_CRON_SECRET:
      envName === "NOTIFICATION_CRON_SECRET" ? CRON_SECRET : undefined,
    NEXT_PUBLIC_SUPABASE_URL: "https://uwmhquvzbilbfzdrlxmb.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    RESEND_API_KEY,
    RESEND_FROM_EMAIL: FROM_EMAIL,
    APP_URL,
  });

  try {
    const { GET, POST } = await route();
    const handler = method === "GET" ? GET : POST;
    const response = await handler(request(method, `Bearer ${CRON_SECRET}`));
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
    assert.equal(requestHeaders.get("authorization"), `Bearer ${SERVICE_KEY}`);
    assert.equal(requestHeaders.get("apikey"), SERVICE_KEY);
    assert.equal(requestHeaders.get("x-resend-api-key"), RESEND_API_KEY);
    assert.equal(requestHeaders.get("x-resend-from-email-base64"), Buffer.from(FROM_EMAIL, "utf8").toString("base64"));
    assert.equal(requestHeaders.has("x-resend-from-email"), false);
    assert.equal(requestHeaders.get("x-app-url"), new URL(APP_URL).toString());
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
}

test("Vercel Cron GET authorizes and forwards production email configuration", async () => {
  await runWithSecret("CRON_SECRET", "GET");
});

test("authenticated manual POST dispatch remains supported", async () => {
  await runWithSecret("CRON_SECRET", "POST");
});

test("the legacy notification secret remains a fallback", async () => {
  await runWithSecret("NOTIFICATION_CRON_SECRET", "POST");
});

test("the dedicated notification secret is accepted alongside a different shared cron secret", async () => {
  await runWithSecret(
    "NOTIFICATION_CRON_SECRET",
    "POST",
    "different-shared-cron-secret",
  );
});

test("an unauthenticated request is rejected before the Edge Function is called", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return Response.json({
      claimed: 0, sent: 0, failed: 0,
      employer_sent: 0,
      employer_accepted_application_ids: [],
      direct_claimed: 0, direct_sent: 0, direct_failed: 0,
      direct_accepted_application_ids: [],
    });
  }) as typeof fetch;
  const restore = withEnv({
    CRON_SECRET: undefined,
    NOTIFICATION_CRON_SECRET: undefined,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    RESEND_API_KEY: undefined,
    RESEND_FROM_EMAIL: undefined,
    APP_URL: undefined,
  });

  try {
    const { GET } = await route();
    const response = await GET(request("GET"));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});
