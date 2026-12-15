import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("only active candidate accounts without an employer membership can view employer contacts", () => {
  const migration = read(
    "supabase/migrations/20261215230000_v4_candidate_only_contact_visibility_no_markers.sql",
  );
  const userDal = read("src/server/dal/user.ts");
  const jobPage = read("src/app/[locale]/(public)/jobs/[slug]/page.tsx");
  const companyPage = read("src/app/[locale]/(public)/companies/page.tsx");
  const companyDal = read("src/server/dal/companies.ts");

  assert.match(
    migration,
    /create or replace function public\.can_view_employer_contacts[\s\S]*?actor_profile\.status = 'active'[\s\S]*?public\.candidate_profiles[\s\S]*?not exists[\s\S]*?public\.company_members[\s\S]*?status = 'active'/,
    "contact entitlement requires an active candidate profile and no active employer membership",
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
  assert.doesNotMatch(
    migration,
    /drop policy if exists companies_read_active_member/,
    "employers must retain access to manage their own company record",
  );

  assert.match(
    userDal,
    /getActiveCandidateViewerContact[\s\S]*?getActiveCandidateContact\(\)[\s\S]*?from\("company_members"\)[\s\S]*?return employerMembership \? null : candidate/,
    "the server-rendered contact entitlement must fail closed for employer members",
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

test("candidate sign-up and sign-in initialize the candidate account marker", () => {
  const userDal = read("src/server/dal/user.ts");
  const actions = read("src/features/identity/actions.ts");
  const callback = read("src/app/[locale]/auth/callback/route.ts");

  assert.match(
    userDal,
    /ensureCandidateProfileForCurrentUser[\s\S]*?from\("company_members"\)[\s\S]*?if \(employerMembership\) return[\s\S]*?from\("candidate_profiles"\)[\s\S]*?upsert/,
    "candidate initialization must not create candidate access for an employer account",
  );
  assert.match(
    actions,
    /result\.data\.audience === "candidate"[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "password sign-in and immediate sign-up must provision candidate access for candidate accounts",
  );
  assert.match(
    callback,
    /audience === "candidate"[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "email confirmation and OAuth callback must provision candidate access for candidate sign-ups",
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
