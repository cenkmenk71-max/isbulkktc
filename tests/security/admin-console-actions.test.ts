import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const siteHeader = read("../../src/components/layout/site-header.tsx");
const adminNav = read("../../src/components/admin/admin-console-nav.tsx");
const talentImport = read("../../src/features/talent-pool/import-talent-pool.ts");
const talentAi = read("../../src/features/talent-pool/ai-convert-talent-pool.ts");
const paymentConfirmationAction = read("../../src/features/billing/legacy-admin-payment-confirmation-action.ts");
const contentSchemas = read("../../src/features/editorial/admin-content-schemas.ts");
const adminHardeningMigration = read("../../supabase/migrations/20261214090000_v4_admin_console_hardening.sql");
const paymentAdminPage = read("../../src/app/[locale]/(admin)/admin/payments/pending/page.tsx");
const companyAdminPage = read("../../src/app/[locale]/(admin)/admin/company-profiles/page.tsx");
const talentPoolAdminPage = read("../../src/app/[locale]/(admin)/admin/talent-pool/page.tsx");
const jobAdminPage = read("../../src/app/[locale]/(admin)/admin/jobs/page.tsx");
const packageAdminPage = read("../../src/app/[locale]/(admin)/admin/packages/page.tsx");
const contentAdminPage = read("../../src/app/[locale]/(admin)/admin/content/page.tsx");
const outreachAdminPage = read("../../src/app/[locale]/(admin)/admin/outreach/page.tsx");
const aiPreCheckAction = read("../../src/features/admin/ai-pre-check.ts");
const talentPoolClient = read("../../src/features/talent-pool/admin-talent-pool-client.tsx");
const adminStyles = read("../../src/styles/global.css");
const companyQueueMigration = read("../../supabase/migrations/20261214140000_v4_admin_company_queue_pagination.sql");
const companyQueueDal = read("../../src/server/dal/companies.ts");
const companyDeleteButton = read("../../src/app/[locale]/(admin)/admin/company-profiles/delete-company-button.tsx");
const marketingPreview = read("../../src/server/email/marketing-preview.ts");
const outreachComposer = read("../../src/features/admin/outreach-composer.tsx");


test("the public site header exposes only one admin entry point on desktop and mobile", () => {
  assert.equal((siteHeader.match(/href="\/admin\/company-profiles"/g) ?? []).length, 2);
  assert.doesNotMatch(siteHeader, /href="\/admin\/talent-pool"/);
  assert.match(siteHeader, /navCopy\('adminPanel'\)/);
});

test("the admin console retains all seven admin modules, including its talent-pool tab", () => {
  for (const route of [
    "/admin/company-profiles",
    "/admin/talent-pool",
    "/admin/jobs",
    "/admin/packages",
    "/admin/payments/pending",
    "/admin/content",
    "/admin/outreach",
  ]) {
    assert.ok(adminNav.includes(`href: "${route}"`), `missing admin tab ${route}`);
  }
});

test("all talent-pool mutating actions require current AAL2 and use authenticated server clients", () => {
  for (const [source, label] of [
    [talentImport, "JSON import"],
    [talentAi, "AI conversion/import and delete"],
  ] as const) {
    assert.match(source, /getPlatformAdminMfaStatus\(\)/, `${label}: MFA check missing`);
    assert.match(source, /if \(!mfa\.aal2\)/, `${label}: AAL2 result is not enforced`);
    assert.match(source, /await createSupabaseServerClient\(\)/, `${label}: authenticated server client missing`);
    const mfaIndex = source.indexOf("if (!mfa.aal2)");
    const sessionClientIndex = source.indexOf("await createSupabaseServerClient()");
    assert.ok(mfaIndex < sessionClientIndex, `${label}: database client created before MFA`);
    assert.doesNotMatch(source, /createSupabaseServiceClient/);
  }
  assert.doesNotMatch(talentAi, /source:\s*"ai_import"/);
});

test("payment confirmation is AAL2-gated and uses the atomic database RPC", () => {
  const action = paymentConfirmationAction;
  assert.match(action, /getPlatformAdminMfaStatus\(\)/);
  assert.match(action, /if \(!aal2\)/);
  assert.match(action, /admin_confirm_payment/);
  assert.doesNotMatch(action, /admin_assign_company_job_package/);
  assert.doesNotMatch(action, /\.from\("payment_confirmations"\)[\s\S]*?\.delete\(/);
  assert.match(action, /z\.string\(\)\.uuid\(\)/);
});

test("the managed-content editor accepts Hebrew while SQL read and write guards accept it", () => {
  assert.match(contentSchemas, /"he"/);
  assert.match(adminHardeningMigration, /site_content_locale_check/);
  assert.match(adminHardeningMigration, /admin_upsert_site_content[\s\S]*?'he'/);
  assert.match(adminHardeningMigration, /get_public_site_content[\s\S]*?'he'/);
});

test("verified companies show their true status and no impossible verification actions", () => {
  assert.match(companyAdminPage, /verificationStatusLabel\(company\.verification_status\)/);
  assert.match(companyAdminPage, /company\.verification_status !== "verified"/);
  for (const locale of ["tr", "en", "ru", "el", "fa", "de", "he"]) {
    const messages = JSON.parse(read(`../../src/messages/${locale}.json`));
    assert.ok(
      messages.CompanyReview.verificationVerified,
      `${locale}: verified company status label is missing`,
    );
  }
});

test("company and job AI pre-check server action independently enforces AAL2 and bounded input", () => {
  assert.match(aiPreCheckAction, /getPlatformAdminMfaStatus\(\)/);
  assert.match(aiPreCheckAction, /if \(!aal2\)/);
  assert.doesNotMatch(aiPreCheckAction, /hasAssignedPlatformRole/);
  assert.match(aiPreCheckAction, /MAX_AI_PRECHECK_INPUT_LENGTH = 30_000/);
  assert.match(aiPreCheckAction, /JobPreCheckDataSchema/);
  assert.match(aiPreCheckAction, /CompanyPreCheckDataSchema/);
  const mfaGate = aiPreCheckAction.indexOf("if (!aal2)");
  const aiProvider = aiPreCheckAction.indexOf("requestGeminiPreCheck(payload");
  assert.ok(mfaGate >= 0 && aiProvider > mfaGate, "provider calls must follow the AAL2 check");
});

test("all seven admin modules enforce AAL2 before reading protected data", () => {
  const cases = [
    {
      name: "company management",
      source: companyAdminPage,
      data: "getAdminCompanyProfileReviewQueues()",
    },
    {
      name: "talent pool",
      source: talentPoolAdminPage,
      data: 'const supabase = await createSupabaseServerClient()',
    },
    {
      name: "job moderation",
      source: jobAdminPage,
      data: "getPendingJobsForReview(",
    },
    {
      name: "job packages",
      source: packageAdminPage,
      data: "getAdminPackageConsoleData()",
    },
    {
      name: "pending payments",
      source: paymentAdminPage,
      data: "getPendingPayments()",
    },
    {
      name: "content management",
      source: contentAdminPage,
      data: "getAdminSiteContentEntries()",
    },
    {
      name: "outreach emails",
      source: outreachAdminPage,
      data: "const hasResendKey",
    },
  ] as const;

  for (const item of cases) {
    assert.match(item.source, /getPlatformAdminMfaStatus\(\)/, `${item.name}: MFA lookup missing`);
    assert.match(item.source, /if \(!mfa\.aal2\)/, `${item.name}: AAL2 gate missing`);
    assert.match(item.source, /<AdminMfaGate/, `${item.name}: MFA challenge UI missing`);
    const gate = item.source.indexOf("if (!mfa.aal2)");
    const protectedRead = item.source.indexOf(item.data);
    assert.ok(gate >= 0 && protectedRead > gate, `${item.name}: protected read happens before MFA gate`);
  }
});

test("manual WhatsApp and email payments use the protected legacy confirmation queue", () => {
  assert.ok(paymentAdminPage.includes("getPlatformAdminMfaStatus()"));
  assert.ok(paymentAdminPage.includes("if (!mfa.aal2)"));
  assert.ok(paymentAdminPage.includes("getPendingPayments()"));
  assert.ok(paymentConfirmationAction.includes("admin_confirm_payment"));
  assert.doesNotMatch(
    paymentAdminPage,
    /getAdminPaymentConsoleData|admin_list_payment_review_queue|admin_list_payment_instruction_versions|PaymentInstructionsForm|PaymentReconciliationForm/,
  );
  assert.ok(
    paymentAdminPage.indexOf("if (!mfa.aal2)") <
      paymentAdminPage.indexOf("getPendingPayments()"),
    "the external payment queue must not be read before AAL2 verification",
  );
});

test("imported candidate rows are RLS-forced and restricted to AAL2 platform admins", () => {
  assert.match(adminHardeningMigration, /force row level security/i);
  assert.match(adminHardeningMigration, /talent_pool_entries_read_admin/);
  assert.match(adminHardeningMigration, /using \(\(select public\.has_platform_role\('platform_admin'\)\)\)/i);
  assert.match(adminHardeningMigration, /drop policy if exists talent_pool_entries_read_searchable/i);
});


test("AI-converted talent-pool records can be edited and imported without a second action", () => {
  assert.ok(talentPoolClient.includes('const currentConvertedJson = convertedJson ?? aiState.json ?? "";'));
  assert.ok(talentPoolClient.includes("value={currentConvertedJson}"));
  assert.ok(talentPoolClient.includes("disabled={isImportingConverted || !currentConvertedJson.trim()}"));
  assert.doesNotMatch(talentPoolClient, /readOnly/);
});

test("talent-pool deletion does not permanently lock all remaining rows", () => {
  assert.ok(talentPoolClient.includes("const [deleteState, deleteAction, isDeleting] = useActionState"));
  assert.ok(talentPoolClient.includes("disabled={isDeleting}"));
  assert.doesNotMatch(talentPoolClient, /disabled=\{[^}]*deleteState\.status/);
  assert.ok(talentPoolClient.includes('((entry.skills?.length ?? 0) > 5 ? "…" : "")'));
});

test("admin desktop composer styles are outside the mobile-only block", () => {
  const talentStylesIndex = adminStyles.indexOf(".admin-talent-pool-stats {");
  const precedingMediaIndex = adminStyles.lastIndexOf("@media", talentStylesIndex);
  const precedingCloseIndex = adminStyles.lastIndexOf("}", talentStylesIndex);
  assert.ok(talentStylesIndex >= 0);
  assert.ok(precedingCloseIndex > precedingMediaIndex);
  assert.ok(adminStyles.includes(".admin-outreach-status-card {"));
  assert.ok(adminStyles.includes(".admin-payments-table-container {"));
});


test("talent-pool database failures are never rendered as an empty candidate pool", () => {
  const errorGuard = talentPoolAdminPage.indexOf(
    "importedResult.error || memberResult.error || entriesResult.error",
  );
  const candidateCountMapping = talentPoolAdminPage.indexOf(
    "const importedCandidates = importedResult.count;",
  );

  assert.ok(errorGuard >= 0, "all three database query errors must be checked");
  assert.ok(
    candidateCountMapping > errorGuard,
    "candidate counts must only be mapped after successful database queries",
  );
  assert.match(talentPoolAdminPage, /importedCode: importedResult\.error\?\.code/);
  assert.match(talentPoolAdminPage, /memberCode: memberResult\.error\?\.code/);
  assert.match(talentPoolAdminPage, /entriesCode: entriesResult\.error\?\.code/);
  assert.match(talentPoolAdminPage, /throw new Error\("Talent-pool counts and records could not be loaded\."/);
});


test("talent-pool records use server-side search, filters and stable 25-row pagination", () => {
  assert.match(talentPoolAdminPage, /TALENT_POOL_PAGE_SIZE = 25/);
  assert.match(talentPoolAdminPage, /count: "exact"/);
  assert.match(talentPoolAdminPage, /entriesQuery\.range\(/);
  assert.match(talentPoolAdminPage, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(talentPoolAdminPage, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(talentPoolAdminPage, /\.eq\("location", locationFilter\)/);
  assert.match(talentPoolAdminPage, /\.eq\("source", sourceFilter\)/);
  assert.match(talentPoolClient, /pageCount/);
  assert.match(talentPoolClient, /previousPage/);
  assert.match(talentPoolClient, /nextPage/);
});

test("company review and verification queues are searchable, paginated and MFA-gated in SQL", () => {
  assert.match(companyQueueMigration, /security definer/i);
  assert.match(companyQueueMigration, /has_platform_role\('platform_admin'\)/);
  assert.match(companyQueueMigration, /revoke all on function public\.admin_list_company_records_page/);
  assert.match(companyQueueMigration, /grant execute on function public\.admin_list_company_records_page[\s\S]*to authenticated/);
  assert.match(companyQueueMigration, /pg_catalog\.strpos/);
  assert.match(companyQueueDal, /ADMIN_COMPANY_PAGE_SIZE = 25/);
  assert.match(companyQueueDal, /admin_list_company_records_page/);
  assert.match(companyQueueDal, /buildSubmissionQuery/);
  assert.match(companyAdminPage, /searchParams: Promise/);
  assert.match(companyAdminPage, /verificationStatus/);
  assert.match(companyAdminPage, /submissionPageHref/);
  assert.match(companyAdminPage, /companyPageHref/);
  assert.match(companyAdminPage, /<DeleteCompanyButton[\s\S]*companyId=\{company\.id\}/);
  assert.doesNotMatch(companyAdminPage, /<form action=\{deleteCompanyAction\}/);
});

test("company deletion is validated, single-flight and returns visible success or failure feedback", () => {
  const deleteAction = read("../../src/features/companies/actions.ts");
  assert.match(deleteAction, /z\.string\(\)\.uuid\(\)\.safeParse\(formData\.get\("companyId"\)\)/);
  assert.match(deleteAction, /message: "notFound"/);
  assert.match(companyDeleteButton, /useActionState\(deleteCompany, initialState\)/);
  assert.match(companyDeleteButton, /disabled=\{pending\}/);
  assert.match(companyDeleteButton, /window\.confirm/);
  assert.ok(companyDeleteButton.includes('t("deletionMessages.deleted")'));
  assert.ok(companyDeleteButton.includes('t("deletionMessages.unauthorized")'));
  assert.ok(companyDeleteButton.includes('t("deletionMessages.invalid")'));
  assert.ok(companyDeleteButton.includes('t("deletionMessages.notFound")'));
  assert.ok(companyDeleteButton.includes('t("deletionMessages.failed")'));
  assert.ok(!companyDeleteButton.includes('deletionMessages.${feedbackKey}'));
});

test("admin outreach previews use the production marketing renderer in all seven locales", () => {
  assert.match(marketingPreview, /EMAIL_LOCALES/);
  assert.match(marketingPreview, /renderMarketingEmail\(/);
  assert.ok(marketingPreview.includes('siteUrl: new URL(locale === "tr" ? "/" : `/${locale}/`, "https://isbulkktc.com").toString()'), "each language must link to its localized package route");
  assert.match(marketingPreview, /https:\/\/isbulkktc\.com\/api\/email\/unsubscribe\?preview=admin-console/);
  assert.match(outreachComposer, /previewHtmlByLocale\[previewLocale\]/);
  assert.match(outreachComposer, /type OutreachLocale = "tr" \| "en" \| "ru" \| "el" \| "fa" \| "de" \| "he"/);
  assert.doesNotMatch(outreachComposer, /MARKETING_PREVIEW_HTML/);
  assert.match(outreachComposer, /sandbox=""/);
  for (const locale of ["tr", "en", "ru", "el", "fa", "de", "he"]) {
    assert.ok(outreachComposer.includes(`code: "${locale}"`), `${locale}: recipient selector missing`);
  }
});

test("outreach keeps explicit language codes optional and preserves fail-closed bulk sending", () => {
  assert.match(outreachComposer, /requestedLocale = parts\[2\]/);
  assert.match(outreachComposer, /bulkLocaleErrors/);
  assert.match(outreachComposer, /disabled=\{true\}/);
  const outreachAction = read("../../src/features/admin/outreach-actions.ts");
  assert.match(outreachAction, /if \(!testMode\)/);
  assert.match(outreachAction, /recipients\.length > 0/);
  assert.match(outreachAction, /getPlatformAdminMfaStatus\(\)/);
  assert.match(outreachAction, /emailConfirmed/);
});
