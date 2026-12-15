import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("any active authenticated member receives employer contacts without a candidate profile", () => {
  const migration = read(
    "supabase/migrations/20261215133000_v4_active_member_employer_contact_access.sql",
  );

  assert.doesNotMatch(
    migration,
    /candidate_profiles/,
    "candidate professional-profile completion must not be used as an account-membership gate",
  );
  assert.match(
    migration,
    /create policy companies_read_verified_active[\s\S]*?actor_profile\.status = 'active'[\s\S]*?\);/,
    "verified-company contacts must be visible to any active authenticated account",
  );
  assert.match(
    migration,
    /create policy company_directory_overrides_read_active[\s\S]*?actor_profile\.status = 'active'[\s\S]*?\);/,
    "directory override contacts must use the same active-account boundary",
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_job_details[\s\S]*?actor_profile\.status = 'active'[\s\S]*?into v_has_active_account/,
    "the job detail RPC must reveal contact fields only when profiles.status is active",
  );
  assert.doesNotMatch(
    migration,
    /drop policy if exists companies_read_active_member/,
    "employers must retain their own active company-membership access",
  );
});

test("public company directory exposes only contact-redacted profile text to guests", () => {
  const migration = read(
    "supabase/migrations/20261215142500_v4_public_company_directory_redacted_profiles.sql",
  );
  const companiesDal = read("src/server/dal/companies.ts");

  assert.match(
    migration,
    /revoke select \(profile_description\)[\s\S]*?public\.companies from public, anon/,
    "anonymous PostgREST access must not expose raw verified-company profile text",
  );
  assert.match(
    migration,
    /revoke select \(profile_description\)[\s\S]*?public\.company_directory_overrides from public, anon/,
    "anonymous PostgREST access must not expose raw directory-override profile text",
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_directory_companies[\s\S]*?redact_unregistered_job_contacts/,
    "guest company directory profile descriptions must be redacted inside the database",
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_directory_overrides[\s\S]*?redact_unregistered_job_contacts/,
    "guest directory override descriptions must be redacted inside the database",
  );
  assert.match(
    companiesDal,
    /getPublicCompanyDirectoryOverrides[\s\S]*?rpc\([\s\S]*?get_public_directory_overrides/,
    "guest company-directory overrides must use the safe RPC projection",
  );
  assert.match(
    companiesDal,
    /getAllVerifiedCompanies[\s\S]*?rpc\("get_public_directory_companies"\)/,
    "guest verified-company directory reads must use the safe RPC projection",
  );
});

test("managed branch contacts use a redacted guest RPC and an uncached active-member projection", () => {
  const migration = read(
    "supabase/migrations/20261215170000_v4_gate_managed_directory_contacts.sql",
  );
  const contentDal = read("src/server/dal/content.ts");
  const companiesPage = read("src/app/[locale]/(public)/companies/page.tsx");

  assert.match(
    migration,
    /create or replace function public\.get_public_directory[\s\S]*?'address', null::text[\s\S]*?'phone', null::text[\s\S]*?'email', null::text/,
    "the public directory RPC must keep branch street address, phone and e-mail null",
  );
  assert.match(
    migration,
    /create or replace function public\.get_active_member_directory[\s\S]*?actor_profile\.status = 'active'[\s\S]*?l\.address[\s\S]*?l\.phone[\s\S]*?l\.email/,
    "the member directory RPC must verify profiles.status before returning full branch contacts",
  );
  assert.match(
    migration,
    /revoke all on function public\.get_active_member_directory\(\)[\s\S]*?from public, anon, authenticated[\s\S]*?grant execute on function public\.get_active_member_directory\(\)[\s\S]*?to authenticated/,
    "only authenticated callers may invoke the full directory projection",
  );
  assert.match(
    contentDal,
    /if \(canViewContacts\)[\s\S]*?rpc\("get_active_member_directory"\)[\s\S]*?loadDirectory\(\)/,
    "active-member contacts must use the caller's session; guests must use the public projection",
  );
  assert.match(
    contentDal,
    /const loadDirectory = unstable_cache[\s\S]*?managed-directory-contact-redacted-v2/,
    "only the new redacted public directory data may use the shared cache",
  );
  assert.match(
    companiesPage,
    /getManagedDirectoryEntries\(canViewEmployerContacts\)/,
    "the server page must select the contact projection only after the active-account check",
  );
});

test("candidate-profile completion stays separate from account sign-in", () => {
  const dal = read("src/server/dal/user.ts");
  const actions = read("src/features/identity/actions.ts");
  const callback = read("src/app/[locale]/auth/callback/route.ts");

  assert.doesNotMatch(dal, /ensureCandidateProfileForCurrentUser/);
  assert.doesNotMatch(actions, /ensureCandidateProfileForCurrentUser/);
  assert.doesNotMatch(callback, /ensureCandidateProfileForCurrentUser/);
});

test("managed branch contacts use an uncached authenticated-only directory projection", () => {
  const migration = read(
    "supabase/migrations/20261215170000_v4_gate_managed_directory_contacts.sql",
  );
  const contentDal = read("src/server/dal/content.ts");
  const companiesPage = read("src/app/[locale]/(public)/companies/page.tsx");

  assert.match(
    migration,
    /create or replace function public\.get_public_directory[\s\S]*?'address', null::text[\s\S]*?'phone', null::text[\s\S]*?'email', null::text/,
    "the anonymous managed-directory RPC must never return branch contacts",
  );
  assert.match(
    migration,
    /create or replace function public\.get_active_member_directory[\s\S]*?actor_profile\.status = 'active'[\s\S]*?l\.address[\s\S]*?l\.phone[\s\S]*?l\.email/,
    "the full directory projection must verify an active session inside Postgres",
  );
  assert.match(
    migration,
    /revoke all on function public\.get_active_member_directory\(\)[\s\S]*?from public, anon, authenticated[\s\S]*?grant execute on function public\.get_active_member_directory\(\)[\s\S]*?to authenticated/,
    "only authenticated callers may invoke the full directory projection",
  );
  assert.match(
    contentDal,
    /if \(canViewContacts\)[\s\S]*?rpc\("get_active_member_directory"\)[\s\S]*?loadDirectory\(\)/,
    "active contacts must be fetched with the cookie-backed caller session while guest reads use the public cache",
  );
  assert.match(
    contentDal,
    /const loadDirectory = unstable_cache/,
    "only the redacted public directory may use the shared cache",
  );
  assert.match(
    companiesPage,
    /getManagedDirectoryEntries\(canViewEmployerContacts\)/,
    "the page must select the member projection only after the server-side active-account check",
  );
});

