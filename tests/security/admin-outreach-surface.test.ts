import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  assert.match(outreachPage, /getOutreachProspects\(requestedPage\)/);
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

test("the CRM table shows independent permission state for each eligible contact channel", () => {
  assert.match(prospectsTable, /intermediaryContact/);
  assert.match(prospectsTable, /sourceContact/);
  assert.match(prospectsTable, /contact\.role === "source"/);
  assert.match(prospectsTable, /permissionStatus/);
  assert.ok(prospectsTable.includes("permissions.map"));
  assert.ok(prospectsTable.includes("labels.channels[permission.channel]"));
  assert.match(prospectsTable, /target="_blank"/);
  assert.match(prospectsTable, /rel="noopener noreferrer"/);
  assert.ok(prospectsAction.includes('source_id: z.string().uuid()'));
  assert.ok(prospectsAction.includes('source_url: z.string().url()'));
  assert.ok(prospectsAction.includes('channel: z.enum(["email", "phone", "sms"])'));
  assert.ok(prospectsAction.includes('select("contact_id,channel,permission_status", { count: "exact" })'));
  assert.ok(prospectsAction.includes('row.contact_kind === "phone"'));
  assert.match(prospectsTable, /contact\.displayName/);
});

test("every contact and vacancy is mapped to a canonical HTTPS source", () => {
  assert.ok(prospectsAction.includes('select("id,prospect_id,source_url,page_number,source_label,publisher_name", { count: "exact" })'));
  assert.ok(prospectsAction.includes('sourceById.get(row.source_id)'));
  assert.ok(prospectsAction.includes('sourceLabel: sourceById.get(row.source_id)!.source_label'));
  assert.ok(prospectsAction.includes('sourceUrl: sourceById.get(row.source_id)!.source_url'));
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
    assert.ok(copy.prospectCrmChannelEmail, locale + " is missing email channel label");
    assert.ok(copy.prospectCrmChannelPhone, locale + " is missing phone channel label");
    assert.ok(copy.prospectCrmChannelSms, locale + " is missing SMS channel label");
    assert.ok(copy.prospectCrmNoPermissionChannel, locale + " is missing no-channel label");
    assert.ok(copy.prospectCrmUnavailable, locale + " is missing migration-state copy");
  }
});

test("Resend configuration is not described as marketing permission", () => {
  for (const locale of locales) {
    assert.ok(messages[locale].AdminOutreach.readyDescription);
  }
  assert.match(messages.en.AdminOutreach.readyDescription, /does not grant permission/);
  assert.match(messages.tr.AdminOutreach.readyDescription, /tek başına.*pazarlama.*izni vermez/);
});


test("composer preserves client-side email validation and duplicate prevention", () => {
  assert.match(outreachComposer, /EMAIL_REGEX/);
  assert.match(outreachComposer, /EMAIL_REGEX\.test/);
  assert.match(outreachComposer, /duplicateEmails/);
  assert.match(outreachComposer, /toLowerCase\(\)/);
});

test("composer preserves the 25-recipient paste limit while sending stays disabled", () => {
  assert.match(outreachComposer, /if \(newRecipients\.length >= 25\) break;/);
  assert.match(outreachComposer, /disabled=\{true\}/);
  assert.match(outreachComposer, /bulkSendDisabled/);
  assert.match(messages.tr.AdminOutreach.bulkPlaceholder, /maksimum 25/);
  assert.match(messages.en.AdminOutreach.bulkPlaceholder, /max 25/);
});

test("outreach input still validates recipient structure and bounded batch size", () => {
  assert.match(outreachActions, /const RecipientSchema = z\.object\(/);
  assert.match(outreachActions, /email: z\.string\(\)\.email\(\)/);
  assert.match(outreachActions, /const OutreachInputSchema = z\.object\(/);
  assert.match(outreachActions, /recipients: z\.array\(RecipientSchema\)\.max\(MAX_BATCH_SIZE\)/);
  assert.match(outreachActions, /OutreachInputSchema\.safeParse\(input\)/);
});

test("outreach test action retains signed unsubscribe link and does not expose secrets", () => {
  assert.match(outreachActions, /unsubscribeUrlFor/);
  assert.match(outreachActions, /isUnsubscribeSigningConfigured/);
  assert.match(outreachActions, /if \(!unsubscribeUrl\)/);
  assert.ok(!/RESEND_API_KEY/.test(outreachActions));
  assert.ok(!/ENGAGEMENT_UNSUBSCRIBE_SECRET/.test(outreachActions));
});

test("legacy direct selection from registered companies and unqualified sales leads is removed", () => {
  assert.ok(!/getCompaniesWithEmail/.test(outreachActions));
  assert.ok(!/getSalesLeadsWithEmail/.test(outreachActions));
  assert.ok(!/from\("companies"\)/.test(outreachActions));
  assert.ok(!/from\("sales_leads"\)/.test(outreachActions));
});

test("CRM queries are paginated, bounded, and scoped to visible prospects", () => {
  assert.match(prospectsAction, /const PAGE_SIZE = 25/);
  assert.match(prospectsAction, /\.range\(start, start \+ PAGE_SIZE\)/);
  assert.match(prospectsAction, /RELATED_ROW_LIMIT = 1000/);
  assert.match(prospectsAction, /count is missing or exceeds the supported row limit/);
  assert.match(prospectsAction, /\.in\("prospect_id", prospectIds\)/);
  assert.match(prospectsAction, /\.in\("contact_id", contactIds\)/);
  assert.match(outreachPage, /searchParams: Promise/);
  assert.match(prospectsTable, /hasNextPage/);
});

test("confirmed marketing permission requires a dedicated hash-identified consent artifact", () => {
  const migration = read("../../supabase/migrations/20261212120000_v4_outreach_prospect_crm.sql");
  assert.match(migration, /'consent_evidence'/);
  assert.match(migration, /evidence_source_type is distinct from 'consent_evidence'/);
  assert.match(migration, /new\.consent_proof_reference is distinct from evidence_sha256/);
  assert.doesNotMatch(migration, /evidence_source_type is distinct from 'manual_note'/);
  assert.match(migration, /translate\(consent_proof_reference, '0123456789abcdef', ''\) = ''/);
});


test("legacy direct batch sender and private recipient artifacts are absent from the repository tree", () => {
  for (const path of [
    "../../scripts/send-outreach-batch.ts",
    "../../send-test-emails.ts",
    "../../firmalar.txt",
    "../../outreach-sent.log",
  ]) {
    assert.equal(existsSync(new URL(path, import.meta.url)), false, path + " must not be tracked");
  }
});
