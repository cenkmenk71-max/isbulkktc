import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const siteHeader = read("../../src/components/layout/site-header.tsx");
const adminNav = read("../../src/components/admin/admin-console-nav.tsx");
const talentImport = read("../../src/features/talent-pool/import-talent-pool.ts");
const talentAi = read("../../src/features/talent-pool/ai-convert-talent-pool.ts");
const paymentPage = read("../../src/app/[locale]/(admin)/admin/payments/pending/page.tsx");
const contentSchemas = read("../../src/features/editorial/admin-content-schemas.ts");
const adminHardeningMigration = read("../../supabase/migrations/20261214090000_v4_admin_console_hardening.sql");
const paymentAdminActions = read("../../src/features/billing/admin-payment-actions.ts");
const paymentAdminPage = read("../../src/app/[locale]/(admin)/admin/payments/pending/page.tsx");
const paymentBillingSchema = read("../../src/features/billing/schemas.ts");
const companyAdminPage = read("../../src/app/[locale]/(admin)/admin/company-profiles/page.tsx");
const talentPoolAdminPage = read("../../src/app/[locale]/(admin)/admin/talent-pool/page.tsx");
const jobAdminPage = read("../../src/app/[locale]/(admin)/admin/jobs/page.tsx");
const packageAdminPage = read("../../src/app/[locale]/(admin)/admin/packages/page.tsx");
const contentAdminPage = read("../../src/app/[locale]/(admin)/admin/content/page.tsx");
const outreachAdminPage = read("../../src/app/[locale]/(admin)/admin/outreach/page.tsx");
const aiPreCheckAction = read("../../src/features/admin/ai-pre-check.ts");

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
  const action = paymentPage.slice(paymentPage.indexOf("async function confirmPaymentAction"));
  assert.match(action, /getPlatformAdminMfaStatus\(\)/);
  assert.match(action, /if \(!aal2\) return/);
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
      data: "getAdminPaymentConsoleData()",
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

test("IBAN admin actions re-check MFA and the payment page uses the protected review read models", () => {
  for (const action of [
    "savePaymentInstructionsAction",
    "reviewPaymentSubmissionAction",
    "reconcilePaymentAction",
  ]) {
    assert.ok(paymentAdminActions.includes(`export async function ${action}`), `${action} is missing`);
  }
  assert.equal(
    (paymentAdminActions.match(/getPlatformAdminMfaStatus\(\)/g) ?? []).length,
    1,
    "all mutation actions share the same current-admin MFA guard",
  );
  assert.match(paymentAdminActions, /if \(!user\) return actionError\("unauthorized"\)/);
  assert.doesNotMatch(paymentAdminActions, /createSupabaseServiceClient/);
  assert.match(paymentAdminPage, /getAdminPaymentConsoleData\(\)/);
  assert.match(paymentAdminPage, /PaymentInstructionsForm/);
  assert.match(paymentAdminPage, /PaymentReconciliationForm/);
  assert.match(paymentAdminPage, /allowAccept=\{false\}/);
  assert.match(paymentAdminPage, /acceptanceUnavailable/);
  assert.match(paymentAdminActions, /result\.data\.decision === "accepted"/);
  assert.match(paymentAdminActions, /actionError\("acceptanceUnavailable"\)/);
  assert.match(paymentBillingSchema, /value\.decision === "rejected" && !value\.notes\?\.trim\(\)/);
});

test("imported candidate rows are RLS-forced and restricted to AAL2 platform admins", () => {
  assert.match(adminHardeningMigration, /force row level security/i);
  assert.match(adminHardeningMigration, /talent_pool_entries_read_admin/);
  assert.match(adminHardeningMigration, /using \(\(select public\.has_platform_role\('platform_admin'\)\)\)/i);
  assert.match(adminHardeningMigration, /drop policy if exists talent_pool_entries_read_searchable/i);
});
