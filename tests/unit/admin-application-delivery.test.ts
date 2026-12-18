import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveAdminApplicationDeliveryRecipients,
} from "../../src/features/jobs/admin-application-delivery-utils";

test("a prefilled listing phone does not block an e-mail recipient when WhatsApp is not opted in", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: " HR@Example.com ",
    recipientWhatsappPhone: "0542 875 07 89",
    whatsappOptIn: false,
    whatsappProviderReady: false,
  });

  assert.deepEqual(result, {
    ok: true,
    recipientEmail: "hr@example.com",
    recipientWhatsappPhone: null,
    whatsappUnavailable: false,
  });
});

test("a phone-only recipient fails closed while the WhatsApp provider is unavailable", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: "",
    recipientWhatsappPhone: "0542 875 07 89",
    whatsappOptIn: true,
    whatsappProviderReady: false,
  });

  assert.deepEqual(result, {
    ok: false,
    reason: "whatsappUnavailable",
  });
});

test("when e-mail exists, unavailable WhatsApp is skipped without blocking e-mail configuration", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: "hr@example.com",
    recipientWhatsappPhone: "0542 875 07 89",
    whatsappOptIn: true,
    whatsappProviderReady: false,
  });

  assert.deepEqual(result, {
    ok: true,
    recipientEmail: "hr@example.com",
    recipientWhatsappPhone: null,
    whatsappUnavailable: true,
  });
});

test("an explicitly opted-in WhatsApp destination is normalized when Meta is ready", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: "",
    recipientWhatsappPhone: "0542 875 07 89",
    whatsappOptIn: true,
    whatsappProviderReady: true,
  });

  assert.deepEqual(result, {
    ok: true,
    recipientEmail: null,
    recipientWhatsappPhone: "+905428750789",
    whatsappUnavailable: false,
  });
});

test("a listing phone without employer opt-in is not treated as a delivery destination", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: "",
    recipientWhatsappPhone: "0542 875 07 89",
    whatsappOptIn: false,
    whatsappProviderReady: true,
  });

  assert.deepEqual(result, {
    ok: false,
    reason: "invalid",
  });
});

test("an invalid opted-in WhatsApp number is rejected instead of being guessed", () => {
  const result = resolveAdminApplicationDeliveryRecipients({
    recipientEmail: "hr@example.com",
    recipientWhatsappPhone: "12345",
    whatsappOptIn: true,
    whatsappProviderReady: true,
  });

  assert.deepEqual(result, {
    ok: false,
    reason: "invalid",
  });
});
