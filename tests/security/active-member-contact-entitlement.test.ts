import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("any active authenticated member receives employer contacts without a candidate profile", () => {
  const migration = read(
    "supabase/migrations/20261215133000_v4_candidate_only_employer_contact_access.sql",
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

test("candidate-profile completion stays separate from account sign-in", () => {
  const dal = read("src/server/dal/user.ts");
  const actions = read("src/features/identity/actions.ts");
  const callback = read("src/app/[locale]/auth/callback/route.ts");

  assert.doesNotMatch(dal, /ensureCandidateProfileForCurrentUser/);
  assert.doesNotMatch(actions, /ensureCandidateProfileForCurrentUser/);
  assert.doesNotMatch(callback, /ensureCandidateProfileForCurrentUser/);
});
