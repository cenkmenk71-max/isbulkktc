import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWhatsAppChatUrl,
  toWhatsAppPhoneDigits,
} from "../../src/features/candidates/whatsapp-share";

test("normalizes explicit international and Turkish national WhatsApp numbers", () => {
  assert.equal(toWhatsAppPhoneDigits("+90 (533) 111-22-33"), "905331112233");
  assert.equal(toWhatsAppPhoneDigits("0090 533 111 22 33"), "905331112233");
  assert.equal(toWhatsAppPhoneDigits("0533 111 22 33"), "905331112233");
  assert.equal(toWhatsAppPhoneDigits("533 111 22 33"), "905331112233");
  assert.equal(toWhatsAppPhoneDigits("+357 99 123456"), "35799123456");
});

test("rejects ambiguous or malformed local WhatsApp numbers", () => {
  assert.equal(toWhatsAppPhoneDigits("392 123 456"), null);
  assert.equal(toWhatsAppPhoneDigits("not-a-phone"), null);
  assert.equal(toWhatsAppPhoneDigits(""), null);
});

test("builds a WhatsApp chat URL with an encoded application message", () => {
  const url = buildWhatsAppChatUrl(
    "+90 533 111 22 33",
    "Merhaba, CV'm ekte.",
  );

  assert.equal(
    url,
    "https://wa.me/905331112233?text=Merhaba%2C%20CV'm%20ekte.",
  );
  assert.equal(buildWhatsAppChatUrl("invalid", "Hello"), null);
});
