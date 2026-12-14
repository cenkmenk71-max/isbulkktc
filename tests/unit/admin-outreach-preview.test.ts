import assert from "node:assert/strict";
import test from "node:test";

import { prepareAdminOutreachPreviewHtml } from "../../src/features/admin/outreach-preview";

test("admin email preview opens real links outside the iframe sandbox", () => {
  const source = [
    '<a href="https://isbulkktc.com/packages#package-buyume">Package</a>',
    '<a href="https://wa.me/905391316421?text=hello">WhatsApp</a>',
    '<a href="tel:+905391316421">Phone</a>',
    '<a href="mailto:info@isbulkktc.com">Email</a>',
  ].join(" ");
  const html = prepareAdminOutreachPreviewHtml(source);
  assert.equal((html.match(/target="_blank"/g) ?? []).length, 4);
  assert.equal((html.match(/rel="noopener noreferrer"/g) ?? []).length, 4);
  assert.ok(html.includes('href="https://isbulkktc.com/packages#package-buyume"'));
  assert.ok(html.includes('href="https://wa.me/905391316421?text=hello"'));
  assert.ok(html.includes('href="tel:+905391316421"'));
  assert.ok(html.includes('href="mailto:info@isbulkktc.com"'));
});

test("admin preview leaves the deliberately unsigned preview unsubscribe inert", () => {
  const source = '<a href="https://isbulkktc.com/api/email/unsubscribe?preview=admin-console">Unsubscribe</a>';
  const html = prepareAdminOutreachPreviewHtml(source);
  assert.ok(html.includes('href="#preview-only-unsubscribe"'));
  assert.ok(html.includes('aria-disabled="true"'));
  assert.ok(html.includes('data-preview-only="unsubscribe"'));
  assert.ok(!html.includes("https://isbulkktc.com/api/email/unsubscribe?preview=admin-console"));
  assert.ok(!html.includes('target="_blank"'));
});

test("admin preview preserves an existing link target and rel policy", () => {
  const source = '<a href="https://example.com" target="_self" rel="noreferrer">Link</a>';
  assert.equal(prepareAdminOutreachPreviewHtml(source), source);
});

test("admin preview keeps sample auth and consent tokens inert", () => {
  const source = [
    '<a href="https://isbulkktc.com/auth/callback?code=SAMPLE">Confirm</a>',
    '<a href="https://isbulkktc.com/api/email/confirm-marketing?token=PREVIEW-ONLY">Consent</a>',
  ].join(" ");
  const html = prepareAdminOutreachPreviewHtml(source);
  assert.equal((html.match(/data-preview-only="token"/g) ?? []).length, 2);
  assert.ok(!html.includes("code=SAMPLE"));
  assert.ok(!html.includes("token=PREVIEW-ONLY"));
  assert.ok(!html.includes('target="_blank"'));
});
