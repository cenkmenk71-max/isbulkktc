import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readMessages = (locale: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as Record<string, unknown>;

function isMessageObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flattenMessages(
  messages: Record<string, unknown>,
  prefix = "",
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      result[path] = value;
    } else if (isMessageObject(value)) {
      Object.assign(result, flattenMessages(value, path));
    } else {
      throw new TypeError(`Invalid message value at ${path}`);
    }
  }
  return result;
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\\{([a-zA-Z][\\w]*)(?:,|\\})/g)]
    .map(([, name]) => name)
    .sort();
}

const publicSeoKeys = [
  "BlogMeta.title",
  "BlogMeta.description",
  "BlogPage.eyebrow",
  "BlogPage.title",
  "BlogPage.lead",
  "BlogPage.feedAsideLabel",
  "BlogPage.feedAsideBody",
  "BlogPage.feedKicker",
  "BlogPage.feedTitle",
  "FeatureStrip.ariaLabel",
  "FeatureStrip.trustedTitle",
  "FeatureStrip.trustedBody",
  "FeatureStrip.localTitle",
  "FeatureStrip.localBody",
  "FeatureStrip.applyTitle",
  "FeatureStrip.applyBody",
  "JobDetail.eyebrow",
  "JobDetail.backToListings",
  "JobDetail.locationNotSpecified",
  "JobDetail.publishedOn",
  "JobDetail.descriptionTitle",
  "JobDetail.responsibilitiesTitle",
  "JobDetail.requirementsTitle",
  "JobDetail.companyLabel",
  "JobDetail.companyLocation",
  "JobDetail.companyDirectoryLink",
  "JobDetail.sourceAttributionLink",
  "JobDetail.platformBadge",
  "JobDetail.sourceBadge",
  "JobDetail.workLocationLabel",
  "JobDetail.applicationContactTitle",
  "JobDetail.applicationContactPerson",
  "JobDetail.applicationInstructionsLabel",
  "JobDetail.callToApply",
  "JobDetail.whatsappToApply",
  "JobDetail.emailToApply",
  "JobDetail.openApplicationForm",
  "JobDetail.companySourceProfileLink",
  "JobDetail.originalListingLink",
  "DistrictPage.eyebrow",
  "DistrictPage.metaTitle",
  "DistrictPage.metaDescription",
  "DistrictPage.intro",
  "DistrictPage.emptyTitle",
  "DistrictPage.emptyDescription",
  "DistrictPage.browseAll",
  "DistrictPage.otherDistricts",
  "JobTypePage.eyebrow",
  "JobTypePage.metaTitle",
  "JobTypePage.metaDescription",
  "JobTypePage.intro",
  "JobTypePage.emptyTitle",
  "JobTypePage.emptyDescription",
  "JobTypePage.browseAll",
  "JobTypePage.otherTypes",
  "JobTypePage.districts",
  "Guides.eyebrow",
  "Guides.title",
  "Guides.lead",
  "Guides.updated",
  "Guides.readMinutes",
  "Guides.ctaBody",
  "Guides.ctaJobs",
  "Guides.ctaRegister",
  "Guides.moreGuides",
  "Guides.metaTitle",
  "Guides.metaDescription",
  "FaqPage.eyebrow",
  "FaqPage.title",
  "FaqPage.lead",
  "FaqPage.metaTitle",
  "FaqPage.metaDescription",
  "FaqPage.ctaBody",
  "FaqPage.ctaJobs",
  "FaqPage.ctaContact",
] as const;

test("Hebrew public SEO copy is translated and keeps its interpolation placeholders", () => {
  const english = flattenMessages(readMessages("en"));
  const hebrew = flattenMessages(readMessages("he"));

  for (const key of publicSeoKeys) {
    assert.ok(english[key], `English source message ${key} must exist`);
    assert.ok(hebrew[key], `Hebrew message ${key} must exist`);
    assert.notEqual(
      hebrew[key],
      english[key],
      `Hebrew public SEO message ${key} must not fall back to English copy`,
    );
    assert.match(
      hebrew[key],
      /\\p{Script=Hebrew}/u,
      `Hebrew public SEO message ${key} must contain Hebrew text`,
    );
    assert.deepEqual(
      placeholders(hebrew[key]),
      placeholders(english[key]),
      `Hebrew public SEO message ${key} must preserve its interpolation placeholders`,
    );
  }
});
