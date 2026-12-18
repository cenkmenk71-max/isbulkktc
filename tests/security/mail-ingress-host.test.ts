import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const proxySource = readFileSync(
  new URL("../../src/proxy.ts", import.meta.url),
  "utf8",
);
const nextConfigSource = readFileSync(
  new URL("../../next.config.ts", import.meta.url),
  "utf8",
);
const escapedHostMatcher = String.raw`value: "^hooks\\.isbulkktc\\.com\\.?$"`;

test("the dedicated mail host runs Proxy on every path, including API and static paths", () => {
  assert.ok(proxySource.includes('source: "/:path*"'));
  assert.ok(proxySource.includes("locale: false"));
  assert.ok(proxySource.includes(escapedHostMatcher));
  assert.ok(proxySource.includes("isMailIngressHost(request.nextUrl.hostname)"));
  assert.ok(proxySource.includes("isAllowedMailIngressRequest(request.method, pathname)"));
});

test("the dedicated mail host is noindex and uncacheable", () => {
  assert.ok(nextConfigSource.includes(escapedHostMatcher));
  assert.ok(nextConfigSource.includes('{ key: "X-Robots-Tag", value: "noindex, nofollow" }'));
  assert.ok(nextConfigSource.includes('{ key: "Cache-Control", value: "no-store" }'));
});

test("the live Proxy guard rejects pages, unrelated APIs, the Resend webhook and non-POST methods", async () => {
  const requests = [
    new NextRequest("https://hooks.isbulkktc.com/"),
    new NextRequest("https://hooks.isbulkktc.com/login"),
    new NextRequest("https://hooks.isbulkktc.com/api/push/dispatch", { method: "POST" }),
    new NextRequest("https://hooks.isbulkktc.com/api/email/resend-webhook", { method: "GET" }),
    new NextRequest("https://hooks.isbulkktc.com/api/email/resend-webhook", { method: "POST" }),
  ];

  for (const request of requests) {
    const response = await proxy(request);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0, must-revalidate");
  }
});

test("the live Proxy guard forwards an allowlisted POST to its authenticated route handler", async () => {
  const response = await proxy(
    new NextRequest("https://hooks.isbulkktc.com/api/email/acquisition-campaign", { method: "POST" }),
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-middleware-next"), "1");
});


test("production deployment aliases redirect before auth and preserve the mail-ingress exception", async () => {
  const previous = {
    vercelEnvironment: process.env.VERCEL_ENV,
    publicAppUrl: process.env.NEXT_PUBLIC_APP_URL,
    appUrl: process.env.APP_URL,
  };

  try {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://isbulkktc.com";
    delete process.env.APP_URL;

    const aliasResponse = await proxy(
      new NextRequest(
        "https://isbulkktc-prod.vercel.app/en/auth/callback?flow=oauth&code=synthetic-code&sb_flow_id=505e96d1e1a6debd9cdd3e80cf443a0b",
      ),
    );

    assert.equal(aliasResponse.status, 308);
    assert.equal(
      aliasResponse.headers.get("location"),
      "https://isbulkktc.com/en/auth/callback?flow=oauth&code=synthetic-code&sb_flow_id=505e96d1e1a6debd9cdd3e80cf443a0b",
    );

    const mailIngressResponse = await proxy(
      new NextRequest(
        "https://hooks.isbulkktc.com/api/email/acquisition-campaign",
        { method: "POST" },
      ),
    );

    assert.equal(mailIngressResponse.status, 200);
    assert.equal(mailIngressResponse.headers.get("x-middleware-next"), "1");
  } finally {
    if (previous.vercelEnvironment === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = previous.vercelEnvironment;
    }

    if (previous.publicAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = previous.publicAppUrl;
    }

    if (previous.appUrl === undefined) {
      delete process.env.APP_URL;
    } else {
      process.env.APP_URL = previous.appUrl;
    }
  }
});
