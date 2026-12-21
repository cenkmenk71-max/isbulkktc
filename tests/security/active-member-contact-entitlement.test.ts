import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("only the explicitly selected active candidate workspace can view employer contacts", () => {
  const migration = read(
    "supabase/migrations/20261215230000_v4_candidate_only_contact_visibility_no_markers.sql",
  );
  const audienceMigration = read(
    "supabase/migrations/20261215233000_v4_persist_account_audience_contact_entitlement.sql",
  );
  const selectedModeMigration = read(
    "supabase/migrations/20261216000000_v4_respect_selected_candidate_workspace_mode.sql",
  );
  const userDal = read("src/server/dal/user.ts");
  const jobPage = read("src/app/[locale]/(public)/jobs/[slug]/page.tsx");
  const companyPage = read("src/app/[locale]/(public)/companies/page.tsx");
  const companyDal = read("src/server/dal/companies.ts");

  assert.match(
    selectedModeMigration,
    /create or replace function public\.can_view_employer_contacts[\s\S]*?actor_profile\.status = 'active'[\s\S]*?actor_profile\.account_audience = 'candidate'[\s\S]*?public\.candidate_profiles/,
    "contact entitlement requires an active profile in explicitly selected candidate mode",

  );
  assert.match(
    migration,
    /create policy companies_read_verified_active[\s\S]*?public\.can_view_employer_contacts\(\)/,
    "global verified-company contacts are available only to candidate accounts",
  );
  assert.match(
    migration,
    /create policy company_directory_overrides_read_active[\s\S]*?public\.can_view_employer_contacts\(\)/,
    "global company-directory overrides use the same candidate-only entitlement",
  );
  assert.match(
    audienceMigration,
    /add column if not exists account_audience[\s\S]*?account_audience = 'candidate'[\s\S]*?actor_profile\.account_audience = 'candidate'/,
    "the stored account mode must be candidate before employer contacts can be exposed",
  );
  assert.doesNotMatch(
    migration,
    /drop policy if exists companies_read_active_member/,
    "employers must retain access to manage their own company record",
  );

  assert.match(
    userDal,
    /getActiveCandidateViewerContact[\s\S]*?getActiveCandidateContact\(\)[\s\S]*?user\.accountAudience !== "candidate"[\s\S]*?return candidate/,
    "the server-rendered contact entitlement must follow the explicitly selected candidate mode",
  );
  assert.match(
    jobPage,
    /viewerContact = await getActiveCandidateViewerContact\(\)/,
    "the job-detail page must not use the generic active-member session",
  );
  assert.match(
    companyPage,
    /getActiveCandidateViewerContact/,
    "the public company directory must use candidate-only contact access",
  );
  assert.match(
    companyDal,
    /getActiveCandidateViewerContact/g,
    "company directory DAL reads private fields only for candidate accounts",
  );
});

test("job detail metadata and page body share one request-scoped lookup", () => {
  const jobPage = read("src/app/[locale]/(public)/jobs/[slug]/page.tsx");

  assert.match(
    jobPage,
    /const getPublicJobBySlugOnce = cache\(\(slug: string\) => getPublicJobBySlug\(slug\)\)/,
    "the job lookup must use React's request-scoped cache, not a persistent cross-user cache",
  );
  assert.equal(
    (jobPage.match(/getPublicJobBySlugOnce\(validSlug\.data\)/g) ?? []).length,
    2,
    "metadata and the page body must call the same request-scoped lookup",
  );
  assert.doesNotMatch(
    jobPage,
    /getPublicJobBySlug\(validSlug\.data\)/,
    "neither render path may bypass the shared lookup",
  );
});

test("candidate sign-up and sign-in initialize the candidate account marker", () => {
  const userDal = read("src/server/dal/user.ts");
  const actions = read("src/features/identity/actions.ts");
  const callback = read("src/app/[locale]/auth/callback/route.ts");
  const accountModeMigration = read(
    "supabase/migrations/20261216001000_v4_server_authoritative_account_mode.sql",
  );

  assert.match(
    userDal,
    /ensureCandidateProfileForCurrentUser[\s\S]*?user\.accountAudience !== "candidate"[\s\S]*?from\("candidate_profiles"\)[\s\S]*?upsert/,
    "candidate initialization must only run after the candidate workspace was selected",
  );
  assert.match(
    actions,
    /persistAccountAudienceForCurrentUser\([\s\S]*?result\.data\.audience[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "password sign-in must persist its chosen account mode before candidate provisioning",
  );
  assert.doesNotMatch(
    actions,
    /account_audience:\s*result\.data\.audience/,
    "password sign-up must not expose the server-maintained account mode through mutable Auth metadata",
  );
  assert.match(
    accountModeMigration,
    /insert into public\.profiles \(id, display_name, locale\)[\s\S]*?on conflict \(id\) do nothing/,
    "the auth trigger must initialize profile identity without trusting account-mode metadata",
  );
  assert.match(
    callback,
    /persistAccountAudienceForCurrentUser\(audience\)[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "email confirmation and OAuth callback must persist the selected mode before candidate provisioning",
  );
  assert.match(
    read("src/app/[locale]/(auth)/login/page.tsx"),
    /select\("status, account_audience"\)[\s\S]*?profile\.account_audience/,
    "an already authenticated account must be routed using its stored mode",
  );
});

test("guest and employer contact redaction removes private text without placeholder messages", () => {
  const migration = read(
    "supabase/migrations/20261215230000_v4_candidate_only_contact_visibility_no_markers.sql",
  );
  const directory = read("src/features/companies/directory.ts");
  const detailComponent = read("src/components/jobs/job-detail-experience.tsx");

  assert.doesNotMatch(
    migration,
    /\[(?:Tam konum|İletişim bilgileri|Telefon|E-posta) üyeler için gizlidir\]/,
    "SQL projections must remove contact text rather than insert user-facing placeholders",
  );
  assert.doesNotMatch(
    directory,
    /\[(?:Tam konum|İletişim bilgileri|Telefon|E-posta) üyeler için gizlidir\]/,
    "company-directory text redaction must not insert placeholder messages",
  );
  assert.doesNotMatch(
    detailComponent,
    /job-detail-contact-gate|contactsMembersOnly|contactSignIn|contactSignUp/,
    "job detail must not render an extra hidden-contact warning box",
  );
});
