import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);

function source(path: string): string {
  return readFileSync(new URL(path, root), "utf8");
}

test("public auth pages redirect existing sessions without requiring a session", () => {
  const register = source("src/app/[locale]/(auth)/register/page.tsx");
  const forgotPassword = source(
    "src/app/[locale]/(auth)/forgot-password/page.tsx",
  );
  const resetPassword = source(
    "src/app/[locale]/(auth)/reset-password/page.tsx",
  );

  for (const page of [register, forgotPassword, resetPassword]) {
    assert.doesNotMatch(page, /requireAuthenticatedUser/);
    assert.match(page, /getCurrentUser|getSignedInAuthDestination/);
  }
  assert.match(register, /getSignedInAuthDestination/);
  assert.match(forgotPassword, /getSignedInAuthDestination/);
  assert.match(resetPassword, /redirectLocalized\("\/forgot-password\?error=expired"\)/);
});

test("protected pages guard the session and company resource at page level", () => {
  const routes = [
    source("src/app/[locale]/(company)/company/dashboard/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/new/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/[jobId]/edit/page.tsx"),
    source(
      "src/app/[locale]/(company)/company/dashboard/applications/[applicationId]/page.tsx",
    ),
    source("src/app/[locale]/(candidate)/profile/dashboard/page.tsx"),
  ];

  for (const route of routes) {
    assert.match(route, /requireAuthenticatedUser/);
  }
  assert.match(routes[0], /query\.company && company\.id !== query\.company/);
  assert.match(routes[1], /query\.company && company\.id !== query\.company/);
  assert.match(routes[2], /query\.company && company\.id !== query\.company/);
  assert.match(routes[3], /isJobCompanyMember\(company\.id\)/);
  assert.match(routes[3], /if \(!job\) notFound\(\)/);
  assert.match(routes[4], /getCompanyApplicationDetail/);
  assert.match(routes[4], /getApplicationResume/);
  assert.doesNotMatch(routes[4], /getCompanyApplications|getEmployerWorkspace/);
  assert.match(routes[4], /if \(!application\) notFound\(\)/);
});

test("sensitive admin pages require AAL2 before loading protected data", () => {
  const companyReviews = source(
    "src/app/[locale]/(admin)/admin/company-profiles/page.tsx",
  );
  const talentPool = source(
    "src/app/[locale]/(admin)/admin/talent-pool/page.tsx",
  );
  const pendingPayments = source(
    "src/app/[locale]/(admin)/admin/payments/pending/page.tsx",
  );
  const content = source("src/app/[locale]/(admin)/admin/content/page.tsx");
  const adminMfa = source("src/server/dal/user.ts");
  const adminMfaAction = source("src/features/identity/admin-mfa-actions.ts");

  for (const page of [companyReviews, talentPool, pendingPayments]) {
    assert.match(page, /getPlatformAdminMfaStatus/);
    assert.match(page, /if \(!mfa\.aal2\)/);
    assert.match(page, /AdminMfaGate/);
  }

  assert.ok(
    companyReviews.indexOf("if (!mfa.aal2)") <
      companyReviews.indexOf("getAdminCompanyProfileReviewQueues()"),
  );
  assert.ok(
    talentPool.indexOf("if (!mfa.aal2)") <
      talentPool.indexOf("const supabase = await createSupabaseServerClient()"),
  );
  assert.ok(
    pendingPayments.indexOf("if (!mfa.aal2)") <
      pendingPayments.indexOf("getPendingPayments()"),
  );
  assert.match(adminMfa, /hasAssignedPlatformRole\("platform_admin"\)/);
  assert.match(adminMfa, /supabase\.auth\.getClaims\(\)/);
  assert.match(
    adminMfa,
    /hasVerifiedAal2Claim\(claimsData\?\.claims, user\.id\)/,
  );
  assert.match(adminMfaAction, /supabase\.auth\.getClaims\(\)/);
  assert.match(
    adminMfaAction,
    /hasVerifiedAal2Claim\(claimsData\?\.claims, user\.id\)/,
  );
  assert.doesNotMatch(
    adminMfa + adminMfaAction,
    /getAuthenticatorAssuranceLevel\(/,
    "server admin MFA checks must not read the unverified session assurance helper",
  );

  assert.match(content, /getPlatformAdminMfaStatus/);
  assert.match(content, /if \(!mfa\.aal2\)/);
  assert.match(content, /AdminMfaGate/);
  assert.ok(
    content.indexOf("if (!mfa.aal2)") <
      content.indexOf("getAdminSiteContentEntries()"),
  );
});

test("company dashboard and job editor use the shared workspace navigation", () => {
  const routes = [
    source("src/app/[locale]/(company)/company/dashboard/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/new/page.tsx"),
    source("src/app/[locale]/(company)/company/jobs/[jobId]/edit/page.tsx"),
  ];
  const navigation = source("src/components/company/company-workspace-nav.tsx");

  for (const route of routes) {
    assert.match(route, /CompanyWorkspaceNav/);
  }
  assert.match(navigation, /workspace\.companyProfile/);
  assert.match(navigation, /workspace\.directoryListing/);
  assert.match(navigation, /applicationsTitle/);
  assert.match(navigation, /pathname: "\/company\/jobs"/);
});

test("company registration redirects owners to their existing workspace", () => {
  const page = source("src/app/[locale]/(company)/company/new/page.tsx");
  assert.match(page, /hasActiveCompanyOwnership\(user\.id\)/);
  assert.match(page, /redirectLocalized\("\/company\/dashboard"\)/);
});
