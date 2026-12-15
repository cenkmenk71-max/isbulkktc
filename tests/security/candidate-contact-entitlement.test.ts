import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("only the candidate entry path provisions a candidate profile marker", () => {
  const dal = read("src/server/dal/user.ts");
  const actions = read("src/features/identity/actions.ts");
  const callback = read("src/app/[locale]/auth/callback/route.ts");

  assert.match(
    dal,
    /ensureCandidateProfileForCurrentUser[\s\S]*?from\("candidate_profiles"\)[\s\S]*?upsert\([\s\S]*?user_id: user\.id/,
    "candidate profile provisioning must derive the row owner from the verified session",
  );
  assert.match(
    actions,
    /result\.data\.audience === "candidate"[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "password sign-in and immediate sign-up must initialize a candidate profile only for the candidate audience",
  );
  assert.match(
    callback,
    /ensureCandidateProfileWhenSelected[\s\S]*?audience !== "candidate"[\s\S]*?ensureCandidateProfileForCurrentUser\(\)/,
    "email-confirmation and OAuth callback paths must provision only when the callback audience is candidate",
  );
});

test("employer contact RPC and direct company reads require candidate entitlement", () => {
  const migration = read(
    "supabase/migrations/20261215133000_v4_candidate_only_employer_contact_access.sql",
  );

  assert.match(
    migration,
    /create policy companies_read_verified_active[\s\S]*?public\.candidate_profiles as candidate_profile[\s\S]*?candidate_profile\.user_id = \(select auth\.uid\(\)\)/,
    "verified company rows with employer contacts must require a candidate profile",
  );
  assert.match(
    migration,
    /create policy company_directory_overrides_read_active[\s\S]*?public\.candidate_profiles as candidate_profile[\s\S]*?candidate_profile\.user_id = \(select auth\.uid\(\)\)/,
    "directory override contacts must require a candidate profile",
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_job_details[\s\S]*?public\.candidate_profiles as candidate_profile[\s\S]*?candidate_profile\.user_id = v_actor_id[\s\S]*?into v_has_active_candidate/,
    "the job-detail RPC must require both an active account and candidate profile",
  );
  assert.match(
    migration,
    /create policy companies_read_active_member[\s\S]*?public\.is_active_company_member\(id, null\)/,
    "an active employer member must retain access to their own company row",
  );
});
