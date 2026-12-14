import assert from "node:assert/strict";
import test from "node:test";
import { EMAIL_COPY, EMAIL_LOCALES, MARKETING_CONSENT_COPY, getEmailCopy } from "../../supabase/functions/_shared/email-copy";
import { EMAIL_COPY_EXTRAS, getEmailCopyExtras } from "../../supabase/functions/_shared/email-copy-extras";
import { getMarketingCopy } from "../../supabase/functions/_shared/email-copy-marketing";
import { renderEmailLayout } from "../../supabase/functions/_shared/email-layout";

test("Hebrew is an explicitly maintained email locale across every catalog", () => {
  assert.ok(EMAIL_LOCALES.includes("he"));
  assert.ok(EMAIL_COPY.he);
  assert.ok(EMAIL_COPY_EXTRAS.he);
  assert.ok(MARKETING_CONSENT_COPY.he);
  assert.ok(getEmailCopy("he").auth.confirmationSubject.includes("אשרו"));
  assert.ok(getEmailCopyExtras("he").resume.updateHeading.includes("קורות החיים"));
  assert.ok(getMarketingCopy("he").packages.professional.scope.includes("5"));
  for (const locale of EMAIL_LOCALES) {
    assert.ok(EMAIL_COPY[locale].auth.confirmationSubject);
    assert.ok(EMAIL_COPY_EXTRAS[locale].jobPublished.subject);
    assert.ok(MARKETING_CONSENT_COPY[locale].subject);
    assert.ok(getMarketingCopy(locale).packages.enterprise.scope);
  }
});

test("Hebrew transactional email renders RTL with Hebrew document language", () => {
  const html = renderEmailLayout({
    locale: "he",
    preheader: "אישור כתובת הדוא״ל",
    heading: getEmailCopy("he").auth.confirmationHeading,
    introHtml: "<p>אשרו את כתובת הדוא״ל שלכם.</p>",
    button: { label: "אישור כתובת הדוא״ל", url: "https://isbulkktc.com/he/" },
    footerNote: getEmailCopy("he").footer.reason,
    siteUrl: "https://isbulkktc.com/he/",
  });
  assert.match(html, /<html lang="he" dir="rtl">/);
  assert.match(html, /<div lang="he" dir="rtl">/);
  assert.match(html, /padding-right:14px/);
  assert.match(html, /אשרו את כתובת הדוא״ל/);
});

test("Hebrew marketing consent copy preserves the explicit double-opt-in boundary", () => {
  const copy = MARKETING_CONSENT_COPY.he;
  assert.match(copy.lead, /אשרו את כתובת הדוא״ל/);
  assert.match(copy.ignore, /לא יישלחו הודעות שיווקיות ללא אישורכם/);
  assert.ok(copy.subject && copy.heading && copy.cta && copy.fallback);
});
