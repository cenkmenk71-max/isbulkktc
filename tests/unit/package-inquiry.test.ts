import assert from "node:assert/strict";
import test from "node:test";

import { buildPackageInquiryMessage } from "../../src/components/packages/package-inquiry";

test("formats fixed package duration using the visitor locale", () => {
  const message = buildPackageInquiryMessage({
    template: "Package: %PACKAGE%; duration: %DURATION%; price: %PRICE%.",
    locale: "tr",
    packageName: "Tek İlan",
    durationDays: 7,
    price: "₺690",
    customDuration: "Teklifte belirlenecek",
    customPrice: "Özel teklif",
  });

  assert.equal(message, "Package: Tek İlan; duration: 7 gün; price: ₺690.");
  assert.doesNotMatch(message, /%[A-Z]+%/);
});

test("uses quote copy for enterprise packages without a fixed duration or price", () => {
  const message = buildPackageInquiryMessage({
    template: "%PACKAGE% / %DURATION% / %PRICE%",
    locale: "en",
    packageName: "Enterprise",
    customDuration: "To be agreed in the quote",
    customPrice: "Custom scope · written quote",
  });

  assert.equal(
    message,
    "Enterprise / To be agreed in the quote / Custom scope · written quote",
  );
});

test("does not treat zero or invalid duration as a fixed listing duration", () => {
  const message = buildPackageInquiryMessage({
    template: "%DURATION%",
    locale: "en",
    packageName: "Enterprise",
    durationDays: 0,
    customDuration: "To be agreed in the quote",
    customPrice: "Custom quote",
  });

  assert.equal(message, "To be agreed in the quote");
});
