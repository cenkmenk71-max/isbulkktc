import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  extractMetaWhatsAppStatusEvents,
  verifyMetaWhatsAppWebhookSignature,
} from "./meta-webhook-core";

const APP_SECRET = "test-meta-app-secret-only-for-unit-tests";

function sign(body: string, secret = APP_SECRET) {
  return `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

test("accepts a valid Meta HMAC-SHA256 webhook signature", async () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  assert.equal(
    await verifyMetaWhatsAppWebhookSignature(body, sign(body), APP_SECRET),
    true,
  );
});

test("rejects tampered payloads and signatures from another app secret", async () => {
  const body = JSON.stringify({ entry: [{ changes: [] }] });
  assert.equal(
    await verifyMetaWhatsAppWebhookSignature(body, sign(body), APP_SECRET),
    true,
  );
  assert.equal(
    await verifyMetaWhatsAppWebhookSignature(body, sign(body), "another-secret"),
    false,
  );
  assert.equal(
    await verifyMetaWhatsAppWebhookSignature(
      JSON.stringify({ entry: [{ changes: [{ value: "tampered" }] }] }),
      sign(body),
      APP_SECRET,
    ),
    false,
  );
});

test("rejects absent, malformed and non-hex signatures", async () => {
  const body = "{}";
  for (const signature of [null, "", "sha1=abc", "sha256=xyz", `sha256=${"0".repeat(62)}`]) {
    assert.equal(
      await verifyMetaWhatsAppWebhookSignature(body, signature, APP_SECRET),
      false,
    );
  }
});

test("extracts and de-duplicates sent, delivered, read and failed statuses", () => {
  const events = extractMetaWhatsAppStatusEvents({
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        field: "messages",
        value: {
          statuses: [
            { id: "wamid.sent0001", status: "sent", biz_opaque_callback_data: "b8000000-0000-4000-8000-000000000001" },
            { id: "wamid.sent0001", status: "sent", biz_opaque_callback_data: "b8000000-0000-4000-8000-000000000001" },
            { id: "wamid.delivered1", status: "delivered" },
            { id: "wamid.read0001", status: "read" },
            { id: "wamid.failed001", status: "failed", biz_opaque_callback_data: "not-a-uuid" },
            { id: "wamid.ignored01", status: "deleted" },
            { id: "", status: "read" },
            { id: 12, status: "delivered" },
          ],
        },
      }],
    }],
  });
  assert.deepEqual(events, [
    {
      providerMessageId: "wamid.sent0001",
      outboxId: "b8000000-0000-4000-8000-000000000001",
      status: "sent",
    },
    { providerMessageId: "wamid.delivered1", outboxId: null, status: "delivered" },
    { providerMessageId: "wamid.read0001", outboxId: null, status: "read" },
    { providerMessageId: "wamid.failed001", outboxId: null, status: "failed" },
  ]);
});

test("ignores inbound messages and unknown payload shapes", () => {
  assert.deepEqual(extractMetaWhatsAppStatusEvents({ object: "whatsapp_business_account", entry: [] }), []);
  assert.deepEqual(extractMetaWhatsAppStatusEvents({ entry: [{ changes: [{ value: { messages: [] } }] }] }), []);
  assert.deepEqual(extractMetaWhatsAppStatusEvents(null), []);
  assert.deepEqual(extractMetaWhatsAppStatusEvents({ entry: "invalid" }), []);
});
