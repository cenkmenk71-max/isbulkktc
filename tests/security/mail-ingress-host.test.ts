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
const workerSource = readFileSync(
  new URL("../../worker/index.ts", import.meta.url),
  "utf8",
);
const escapedHostMatcher = String.raw`value: "^hooks\\.isbulkktc\\.com\\.?$"`;
const escapedWorkersDevHostMatcher = String.raw`value: "^isbulkktc\\.muhammedali-kahraman\\.workers\\.dev\\.?$"`;

test("the dedicated mail host runs Proxy on every path, including API and static paths", () => {
  assert.ok(proxySource.includes('source: "/:path*"'));
  assert.ok(proxySource.includes("locale: false"));
  assert.ok(proxySource.includes(escapedHostMatcher));
  assert.ok(proxySource.includes("const hostname = request.nextUrl.hostname;"));
  assert.ok(proxySource.includes("isMailIngressHost(hostname)"));
  assert.ok(proxySource.includes("isAllowedMailIngressRequest(request.method, pathname)"));
});

test("the restricted workers.dev ingress is matched on every path and fail-closed in the Worker", () => {
  assert.ok(proxySource.includes("isWorkersDevMailIngressHost("));
  assert.ok(proxySource.includes("isAllowedWorkersDevIngressRequest("));
  assert.ok(proxySource.includes(escapedWorkersDevHostMatcher));
  assert.ok(workerSource.includes('env.BUILD_ENVIRONMENT === "production"'));
  assert.ok(workerSource.includes('url.hostname.endsWith(".workers.dev")'));
  assert.ok(workerSource.includes("if (!expectedIngressHost)"));
  assert.ok(workerSource.includes("if (!isWorkersDevMailIngressHost(url.hostname, expectedIngressHost))"));
  assert.ok(workerSource.includes("isAllowedWorkersDevIngressRequest(request.method, url.pathname)"));
});

test("the live Proxy guard restricts workers.dev to authenticated machine POST routes", async () => {
  const variable = "MAIL_INGRESS_WORKERS_DEV_HOST";
  const previous = process.env[variable];
  process.env[variable] = "isbulkktc.muhammedali-kahraman.workers.dev";

  try {
    for (const request of [
      new NextRequest("https://isbulkktc.muhammedali-kahraman.workers.dev/"),
      new NextRequest("https://isbulkktc.muhammedali-kahraman.workers.dev/login"),
      new NextRequest("https://isbulkktc.muhammedali-kahraman.workers.dev/api/push/dispatch", { method: "GET" }),
      new NextRequest("https://isbulkktc.muhammedali-kahraman.workers.dev/api/admin/users", { method: "POST" }),
    ]) {
      const response = await proxy(request);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0, must-revalidate");
      assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
    }

    const allowed = await proxy(
      new NextRequest(
        "https://isbulkktc.muhammedali-kahraman.workers.dev/api/push/dispatch",
        { method: "POST" },
      ),
    );
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("x-middleware-next"), "1");
  } finally {
    if (previous === undefined) delete process.env[variable];
    else process.env[variable] = previous;
  }
});

test("the dedicated mail host is noindex and uncacheable", () => {
  assert.ok(nextConfigSource.includes(escapedHostMatcher));
  assert.ok(nextConfigSource.includes('{ key: "X-Robots-Tag", value: "noindex, nofollow" }'));
  assert.ok(nextConfigSource.includes('{ key: "Cache-Control", value: "no-store" }'));
});

test("the live Proxy guard rejects pages, unrelated APIs and non-POST Resend webhook requests", async () => {
  const requests = [
    new NextRequest("https://hooks.isbulkktc.com/"),
    new NextRequest("https://hooks.isbulkktc.com/login"),
    new NextRequest("https://hooks.isbulkktc.com/api/push/dispatch", { method: "POST" }),
    new NextRequest("https://hooks.isbulkktc.com/api/email/resend-webhook", { method: "GET" }),
    new NextRequest("https://hooks.isbulkktc.com/api/email/resend-webhook/", { method: "POST" }),
  ];

  for (const request of requests) {
    const response = await proxy(request);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0, must-revalidate");
  }
});

test("the live Proxy guard forwards allowlisted campaign and signed webhook POSTs", async () => {
  for (const pathname of [
    "/api/email/acquisition-campaign",
    "/api/email/engagement-digest",
    "/api/email/resend-webhook",
  ]) {
    const response = await proxy(
      new NextRequest(`https://hooks.isbulkktc.com${pathname}`, { method: "POST" }),
    );

    assert.equal(response.status, 200, pathname);
    assert.equal(response.headers.get("x-middleware-next"), "1", pathname);
  }
});
