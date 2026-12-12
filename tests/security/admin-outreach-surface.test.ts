import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const outreachPage = read("../../src/app/[locale]/(admin)/admin/outreach/page.tsx");
const outreachActions = read("../../src/features/admin/outreach-actions.ts");
const outreachComposer = read("../../src/features/admin/outreach-composer.tsx");
const prospectsAction = read("../../src/features/admin/outreach-prospect-actions.ts");
const prospectsTable = read("../../src/features/admin/outreach-prospect-table.tsx");

const locales = ["tr", "en", "ru", "el", "fa", "de", "he"] as const;
const messages = Object.fromEntries(locales.map((locale) => [
  locale,
  JSON.parse(read("../../src/messages/" + locale + ".json")),
]));

test("outreach page still requires administrator MFA before rendering private CRM data", () => {
  assert.match(outreachPage, /getPlatformAdminMfaStatus\(\)/);
  assert.match(outreachPage, /if \(!mfa\.aal2\)/);
  assert.match(outreachPage, /getOutreachProspects\(\)/);
  assert.match(outreachPage, /<OutreachProspectTable/);
});

test("CRM read model requires platform role and current AAL2 before database reads", () => {
  const roleIndex = prospectsAction.indexOf('requirePlatformRole("platform_admin")');
  const mfaIndex = prospectsAction.indexOf("getPlatformAdminMfaStatus()");
  const readIndex = prospectsAction.indexOf('from("outreach_prospects")');
  assert.ok(roleIndex >= 0 && mfaIndex > roleIndex && readIndex > mfaIndex);
  assert.match(prospectsAction, /if \(!mfa\.aal2\)/);
  assert.match(prospectsAction, /createSupabaseServerClient/);
  assert.ok(!/createSupabaseServiceClient/.test(prospectsAction));
});

test("legacy send action checks role and MFA before any provider or service-role use", () => {
  const roleIndex = outreachActions.indexOf('requirePlatformRole("platform_admin")');
  const mfaIndex = outreachActions.indexOf("getPlatformAdminMfaStatus()");
  const serviceIndex = outreachActions.indexOf("createSupabaseServiceClient()");
  const sendIndex = outreachActions.indexOf("sendMarketingEmail(");
  assert.ok(roleIndex >= 0 && mfaIndex > roleIndex);
  assert.ok(serviceIndex > mfaIndex);
  assert.ok(sendIndex > serviceIndex);
});

test("legacy composer action refuses every external bulk-send request", () => {
  assert.match(outreachActions, /if \(!testMode\)/);
  assert.match(outreachActions, /Bulk sending is disabled here/);
  assert.match(outreachActions, /Use only the consent-gated acquisition campaign pipeline/);
});

test("the only remaining composer send is restricted to the verified admin mailbox", () => {
  assert.match(outreachActions, /admin\.emailConfirmed/);
  assert.match(outreachActions, /normaliseEmail\(admin\.email/);
  assert.match(outreachActions, /testEmail && normaliseEmail\(testEmail\) !== adminEmail/);
  assert.match(outreachActions, /getPlatformAdminMfaStatus/);
});

test("suppression lookup uses service role and fails closed on any lookup error", () => {
  assert.match(outreachActions, /createSupabaseServiceClient/);
  assert.match(outreachActions, /from\("email_engagement_optouts"\)/);
  assert.match(outreachActions, /if \(optoutError\)/);
  assert.match(outreachActions, /No email was sent/);
  assert.match(outreachActions, /if \(optout\)/);
});

test("test email cannot be redirected to an arbitrary address by a client-supplied value", () => {
  assert.match(outreachComposer, /sendOutreachEmails\(\{ recipients: \[\], testMode: true \}\)/);
  assert.ok(!/prompt\(t\("testEmailPrompt"\)\)/.test(outreachComposer));
});

test("bulk-send control is visibly disabled and includes a security explanation", () => {
  assert.match(outreachComposer, /bulkSendDisabled/);
  assert.match(outreachComposer, /disabled=\{true\}/);
});

test("the CRM table labels intermediary contacts separately and displays permission state", () => {
  assert.match(prospectsTable, /intermediaryContact/);
  assert.match(prospectsTable, /permissionStatus/);
  assert.match(prospectsTable, /contact\.displayName/);
});

test("the CRM is safe before its migration is applied", () => {
  assert.match(prospectsAction, /available: false, prospects: \[\]/);
  assert.match(prospectsTable, /if \(!available\)/);
});

test("all seven supported locales contain the CRM and sending-safety copy", () => {
  for (const locale of locales) {
    const copy = messages[locale].AdminOutreach;
    assert.ok(copy.bulkSendDisabled, locale + " is missing bulk-send safety copy");
    assert.ok(copy.prospectCrmTitle, locale + " is missing CRM title");
    assert.ok(copy.prospectCrmPermissionNotEstablished, locale + " is missing consent status");
    assert.ok(copy.prospectCrmUnavailable, locale + " is missing migration-state copy");
  }
});

test("Resend configuration is not described as marketing permission", () => {
  for (const locale of locales) {
    assert.ok(messages[locale].AdminOutreach.readyDescription);
  }
  assert.match(messages.en.AdminOutreach.readyDescription, /does not grant permission/);
  assert.match(messages.tr.AdminOutreach.readyDescription, /tek başına.*izin vermez/);
});
