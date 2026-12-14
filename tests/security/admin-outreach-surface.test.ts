import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const outreachPage = read("../../src/app/[locale]/(admin)/admin/outreach/page.tsx");
const outreachActions = read("../../src/features/admin/outreach-actions.ts");
const outreachComposer = read("../../src/features/admin/outreach-composer.tsx");
const marketingReadiness = read("../../src/server/email/marketing-readiness.ts");
const trMessages = JSON.parse(read("../../src/messages/tr.json"));
const enMessages = JSON.parse(read("../../src/messages/en.json"));

test("outreach page requires a current administrator AAL2 session", () => {
  assert.match(outreachPage, /getPlatformAdminMfaStatus\(\)/);
  assert.match(outreachPage, /if \(!mfa\.aal2\)/);
  assert.match(outreachPage, /<AdminMfaGate/);
});

test("server action checks the admin role and AAL2 before service-role or mail access", () => {
  const roleIndex = outreachActions.indexOf('requirePlatformRole("platform_admin")');
  const mfaIndex = outreachActions.indexOf("getPlatformAdminMfaStatus()");
  const serviceIndex = outreachActions.indexOf("supabase = createSupabaseServiceClient()");
  const sendIndex = outreachActions.lastIndexOf("sendMarketingEmail({");

  assert.ok(roleIndex >= 0, "platform admin role check is required");
  assert.ok(mfaIndex > roleIndex, "MFA must be checked after role resolution");
  assert.ok(serviceIndex > mfaIndex, "service-role client must be created after AAL2 validation");
  assert.ok(sendIndex > serviceIndex, "mail provider access must follow service-role suppression check");
  assert.match(outreachActions, /if \(!mfa\.aal2\)/);
});

test("server action denies all non-test bulk send requests", () => {
  assert.match(outreachActions, /if \(!testMode\)/);
  assert.match(outreachActions, /Bulk sending is disabled here/);
  assert.match(outreachActions, /Use only the consent-gated acquisition campaign pipeline/);
  assert.match(outreachActions, /recipients\.map\(\(recipient\) =>/);
});

test("test mode cannot carry campaign recipients or redirect to a client-selected address", () => {
  assert.match(outreachActions, /if \(recipients\.length > 0\)/);
  assert.match(outreachActions, /const adminEmail = normaliseEmail\(admin\.email \?\? ""\)/);
  assert.match(outreachActions, /admin\.emailConfirmed/);
  assert.match(outreachActions, /testEmail && normaliseEmail\(testEmail\) !== adminEmail/);
  assert.match(outreachActions, /to: adminEmail/);
  assert.ok(!/to: testEmail/.test(outreachActions));
});

test("suppression lookup is service-role-only and every error fails closed", () => {
  assert.match(outreachActions, /createSupabaseServiceClient/);
  assert.match(outreachActions, /from\("email_engagement_optouts"\)/);
  assert.match(outreachActions, /\.maybeSingle\(\)/);
  assert.match(outreachActions, /if \(optoutError\)/);
  assert.match(outreachActions, /No email was sent/);
  assert.match(outreachActions, /if \(optout\)/);
});

test("self-test email requires a signed unsubscribe URL and keeps secrets server-side", () => {
  assert.match(outreachActions, /isUnsubscribeSigningConfigured\(\)/);
  assert.match(outreachActions, /unsubscribeUrlFor\(adminEmail/);
  assert.match(outreachActions, /if \(!unsubscribeUrl\)/);
  assert.ok(!/RESEND_API_KEY/.test(outreachActions));
  assert.ok(!/ENGAGEMENT_UNSUBSCRIBE_SECRET/.test(outreachActions));
});

test("legacy company and unqualified sales-lead address discovery is removed", () => {
  assert.ok(!/getCompaniesWithEmail/.test(outreachActions));
  assert.ok(!/getSalesLeadsWithEmail/.test(outreachActions));
  assert.ok(!/from\("companies"\)/.test(outreachActions));
  assert.ok(!/from\("sales_leads"\)/.test(outreachActions));
});

test("the visible composer blocks bulk sending while keeping preview separate", () => {
  assert.match(outreachComposer, /bulkSendDisabled/);
  assert.match(outreachComposer, /disabled=\{true\}/);
  assert.match(outreachComposer, /sendOutreachEmails\(\{ recipients: validRecipients, testMode: false \}\)/);
  assert.match(outreachPage, /getAdminMarketingPreviewHtml\(\)/);
  assert.match(outreachComposer, /previewHtmlByLocale\[previewLocale\]/);
  assert.ok(!outreachComposer.includes("MARKETING_PREVIEW_HTML"), "no duplicate static preview remains");
  assert.match(outreachComposer, /sandbox=""/);
  assert.match(trMessages.AdminOutreach.bulkSendDisabled, /devre dışı|kullanmayın|gönder/i);
  assert.ok(enMessages.AdminOutreach.bulkSendDisabled);
});

test("marketing campaign readiness is read-only and fail-closed behind the admin MFA gate", () => {
  assert.match(marketingReadiness, /MARKETING_CAMPAIGN_CONSENT_READY === "true"/);
  assert.match(marketingReadiness, /MARKETING_CRON_SECRET/);
  assert.match(marketingReadiness, /fromEmail: Boolean\(\(process\.env\.EMAIL_FROM \|\| process\.env\.RESEND_FROM_EMAIL\)/);
  assert.match(marketingReadiness, /checks\.fromEmail/);
  assert.match(marketingReadiness, /Object\.values\(checks\)\.every\(\(value\) => value === true\)/);
  assert.match(marketingReadiness, /isUnsubscribeSigningConfigured\(\)/);
  assert.match(marketingReadiness, /marketing_consent_requested_at/);
  assert.match(marketingReadiness, /list_marketing_recipients/);
  assert.match(marketingReadiness, /ffffffff-ffff-ffff-ffff-ffffffffffff/);
  assert.match(marketingReadiness, /email_engagement_optouts/);
  assert.doesNotMatch(marketingReadiness, /sendMarketingEmail|resend\.emails\.send/);
  const gateIndex = outreachPage.indexOf("if (!mfa.aal2)");
  const probeIndex = outreachPage.indexOf("getMarketingCampaignReadiness()");
  assert.ok(gateIndex >= 0 && probeIndex > gateIndex, "service-role probes must run after AAL2 validation");
  assert.match(outreachPage, /readiness\.ready/);
  assert.match(outreachPage, /campaignBlockedTitle/);
});

test("legacy recipient lists, send logs, and direct-send scripts are absent from the tree", () => {
  for (const path of [
    "../../firmalar.txt",
    "../../outreach-sent.log",
    "../../scripts/send-outreach-batch.ts",
    "../../send-test-emails.ts",
  ]) {
    assert.equal(existsSync(new URL(path, import.meta.url)), false, path + " must not be tracked");
  }
});

test("composer uses the server action and never exposes a direct provider client", () => {
  assert.match(outreachComposer, /import.*sendOutreachEmails.*from.*outreach-actions/);
  assert.match(outreachComposer, /await sendOutreachEmails\(/);
  assert.match(outreachComposer, /sendOutreachEmails\(\{ recipients: \[\], testMode: true \}\)/);
  assert.ok(!/prompt\(/.test(outreachComposer), "the browser must not choose a self-test recipient");
  assert.ok(!/fetch\(|axios|resend\./.test(outreachComposer));
});

test("outreach page navigates through the shared admin navigation", () => {
  assert.match(outreachPage, /<AdminConsoleNav \/>/);
  assert.match(trMessages.AdminConsole.outreachEmails, /Tanıtım E-Postaları/);
  assert.match(enMessages.AdminConsole.outreachEmails, /Promotional Emails/);
});
