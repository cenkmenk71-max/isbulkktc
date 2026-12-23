import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWhatsAppApplicationUrl,
  normalizeWhatsAppApplicationPhone,
} from "../../src/features/jobs/whatsapp-application-handoff";

test("normalizes an explicitly international KKTC/Türkiye phone number", () => {
  assert.equal(normalizeWhatsAppApplicationPhone("+90 533 885 65 45"), "905338856545");
});

test("normalizes a local mobile number using the KKTC marketplace country code", () => {
  assert.equal(normalizeWhatsAppApplicationPhone("0533 885 65 45"), "905338856545");
});

test("rejects incomplete or ambiguous phone numbers", () => {
  assert.equal(normalizeWhatsAppApplicationPhone("12345"), null);
  assert.equal(normalizeWhatsAppApplicationPhone("00000000000"), null);
  assert.equal(normalizeWhatsAppApplicationPhone(null), null);
});

test("builds a wa.me link with a prefilled application message but no delivery claim", () => {
  const url = buildWhatsAppApplicationUrl("+90 533 885 65 45", "Ofis Asistanı");
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.hostname, "wa.me");
  assert.equal(parsed.pathname, "/905338856545");
  assert.match(parsed.searchParams.get("text") ?? "", /Ofis Asistanı/);
  assert.match(parsed.searchParams.get("text") ?? "", /CV dosyamı bu sohbete ekleyerek iletiyorum/);
});
