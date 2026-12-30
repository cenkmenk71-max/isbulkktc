import assert from "node:assert/strict";
import test from "node:test";

import {
  isAllowedMailIngressRequest,
  isAllowedWorkersDevIngressRequest,
  isMailIngressHost,
  isWorkersDevMailIngressHost,
  MAIL_INGRESS_HOST,
} from "@/server/email/mail-ingress-host";

test("the mail ingress hostname is an exact, case-insensitive host match", () => {
  assert.equal(MAIL_INGRESS_HOST, "hooks.isbulkktc.com");
  assert.equal(isMailIngressHost("hooks.isbulkktc.com"), true);
  assert.equal(isMailIngressHost("HOOKS.ISBULKKTC.COM"), true);
  assert.equal(isMailIngressHost("hooks.isbulkktc.com."), true);
  assert.equal(isMailIngressHost("hooks.isbulkktc.com.evil.example"), false);
  assert.equal(isMailIngressHost("isbulkktc.com"), false);
  assert.equal(isMailIngressHost("isbulkktc-prod.vercel.app"), false);
});

test("only the two authenticated cron routes and the signed Resend webhook are allowed", () => {
  const allowed = [
    "/api/email/acquisition-campaign",
    "/api/email/engagement-digest",
    "/api/email/resend-webhook",
  ];

  for (const pathname of allowed) {
    assert.equal(isAllowedMailIngressRequest("POST", pathname), true, pathname);
    assert.equal(isAllowedMailIngressRequest("GET", pathname), false, pathname);
    assert.equal(isAllowedMailIngressRequest("PUT", pathname), false, pathname);
  }
});

test("the mail ingress rejects every other route and path variant", () => {
  for (const pathname of [
    "/",
    "/login",
    "/api/auth/callback",
    "/api/push/dispatch",
    "/api/email/resend-webhook/",
    "/api/email/resend-webhook/extra",
    "/api%2Femail/resend-webhook",
    "/_next/static/chunk.js",
    "/robots.txt",
  ]) {
    assert.equal(isAllowedMailIngressRequest("POST", pathname), false, pathname);
  }
});

test("the workers.dev ingress matches only the configured production Worker host", () => {
  const expected = "isbulkktc.muhammedali-kahraman.workers.dev";
  assert.equal(isWorkersDevMailIngressHost(expected, expected), true);
  assert.equal(isWorkersDevMailIngressHost(expected.toUpperCase(), expected), true);
  assert.equal(isWorkersDevMailIngressHost(`${expected}.`, expected), true);
  assert.equal(isWorkersDevMailIngressHost("isbulkktc-qa.muhammedali-kahraman.workers.dev", expected), false);
  assert.equal(isWorkersDevMailIngressHost("isbulkktc.muhammedali-kahraman.workers.dev.evil.example", expected), false);
  assert.equal(isWorkersDevMailIngressHost(expected, undefined), false);
  assert.equal(isWorkersDevMailIngressHost(expected, ""), false);
});

test("workers.dev ingress allows only exact POST callbacks and push dispatch", () => {
  const allowed = [
    "/api/email/acquisition-campaign",
    "/api/email/engagement-digest",
    "/api/email/resend-webhook",
    "/api/push/dispatch",
  ];

  for (const pathname of allowed) {
    assert.equal(isAllowedWorkersDevIngressRequest("POST", pathname), true, pathname);
    assert.equal(isAllowedWorkersDevIngressRequest("GET", pathname), false, pathname);
    assert.equal(isAllowedWorkersDevIngressRequest("PUT", pathname), false, pathname);
  }

  for (const pathname of [
    "/",
    "/login",
    "/api/auth/callback",
    "/api/admin/users",
    "/api/email/resend-webhook/",
    "/api/email/resend-webhook/extra",
    "/api%2Femail/resend-webhook",
    "/_next/static/chunk.js",
  ]) {
    assert.equal(isAllowedWorkersDevIngressRequest("POST", pathname), false, pathname);
  }
});
