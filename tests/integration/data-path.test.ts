import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  mailFailures,
  recorded,
  resetBoundary,
  setRequestHeaders,
} from "./support/harness";

installBoundaryMocks();

/**
 * The data path: action -> DAL -> table/RPC, and how failures travel back.
 *
 * `tests/unit/**` proves the schemas; `tests/e2e/**` proves the happy path in a
 * browser. The gap is the *wiring*: does the action write the row it claims to,
 * to the table it should, with the caller's own id? And when the database answers
 * with an error, does the action surface it — or swallow it and report success?
 *
 * Every test here drives the real action body against the fake edge and asserts
 * on the recorded call, so "the profile is saved" means "an upsert to
 * `candidate_profiles` was attempted with `user_id` set to the session id", not
 * merely "the function returned success".
 */

const ID = "00000000-0000-4000-8000-000000000001";

function form(values: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

/**
 * The candidate profile form submits repeating sections as JSON strings.
 * Missing sections default to empty arrays; malformed JSON is rejected by the
 * server action.
 */
function candidateProfileForm(values: Record<string, string> = {}): FormData {
  return form({
    // The text fields are required strings in the schema; only the repeating
    // sections default, and only when the key is absent rather than `null`.
    headline: "",
    location: "",
    skillsText: "",
    experience: "[]",
    education: "[]",
    languages: "[]",
    certifications: "[]",
    summary: "",
    links: "[]",
    jobTypePreference: "",
    workplaceModePreference: "",
    ...values,
  });
}

function fromCalls(table: string): Extract<RecordedCall, { kind: "from" }>[] {
  return recorded.supabase.filter(
    (call): call is Extract<RecordedCall, { kind: "from" }> => call.kind === "from" && call.table === table,
  );
}

type RecordedCall = (typeof recorded.supabase)[number];

function rpcNames(): string[] {
  return recorded.supabase.filter((call) => call.kind === "rpc").map((call) => (call as { name: string }).name);
}

function rpcArgs(name: string): Record<string, unknown> | undefined {
  const call = recorded.supabase.find((entry) => entry.kind === "rpc" && entry.name === name);
  return call && call.kind === "rpc" ? call.args : undefined;
}

function activeCandidate() {
  return resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID, account_audience: "candidate" }), error: null },
      user_account_types: {
        data: [{ user_id: ID, account_type: "candidate", status: "active" }],
        error: null,
      },
      candidate_profiles: { data: { user_id: ID }, error: null },
    },
  });
}

test("candidate workspace reads only deployed profile columns and keeps raw CV text transient", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID, account_audience: "candidate" }), error: null },
      user_account_types: {
        data: [{ user_id: ID, account_type: "candidate", status: "active" }],
        error: null,
      },
      candidate_profiles: {
        data: {
          user_id: ID,
          headline: "Backend developer",
          location: "Girne",
          skills: ["TypeScript"],
          experience: [],
          education: [],
          languages: [],
          certifications: [],
          summary: "Backend and API development",
          links: [{ label: "Portfolio", url: "https://example.com" }],
          phone: "+90 555 123 4567",
          job_type_preference: ["full_time"],
          workplace_mode_preference: ["remote"],
          availability: "Immediate",
          visibility: "private",
        },
        error: null,
      },
    },
  });

  const { getCandidateWorkspace } = await import("../../src/server/dal/user");
  const workspace = await getCandidateWorkspace();

  assert.equal(workspace.profile.headline, "Backend developer");
  assert.equal(workspace.profile.summary, "Backend and API development");
  assert.deepEqual(workspace.profile.links, [
    { label: "Portfolio", url: "https://example.com" },
  ]);
  assert.equal(workspace.profile.phone, "+90 555 123 4567");
  assert.equal(workspace.profile.jobTypePreference, "full_time");
  assert.equal(workspace.profile.workplaceModePreference, "remote");
  assert.equal(workspace.profile.availability, "Immediate");
  assert.equal(workspace.profile.visibility, "private");
  assert.equal(workspace.profile.cvFullText, null);

  const [profileLookup] = fromCalls("candidate_profiles");
  assert.ok(profileLookup, "the candidate profile lookup must execute");
  assert.ok(
    profileLookup.ops.includes(
      "select:headline, location, skills, experience, education, languages, certifications, summary, links, phone, job_type_preference, workplace_mode_preference, availability, visibility",
    ),
    "the DAL must select only columns present in the deployed table",
  );
  assert.ok(
    !profileLookup.ops.some((operation) => /cv_full_text|salary_expectation/i.test(operation)),
    "the database must not be queried for transient CV text or removed salary column",
  );
});

// ---------------------------------------------------------------------------
// 1. The write goes to the right table, bound to the session's own id.
// ---------------------------------------------------------------------------

test("saving a candidate profile upserts the caller's own row", async () => {
  activeCandidate();

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  const state = await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    candidateProfileForm({
      fullName: "Ada Lovelace",
      headline: "Yazılım geliştirici",
      skillsText: "TypeScript, React",
      summary: "Ürün odaklı yazılım geliştirici",
      jobTypePreference: "full_time",
      workplaceModePreference: "remote",
    }),
  );

  assert.equal(state.status, "success");

  const upserts = fromCalls("candidate_profiles").flatMap((call) => call.ops.filter((op) => op.startsWith("upsert:")));
  assert.equal(upserts.length, 1, "exactly one upsert is expected");
  assert.ok(upserts[0].includes(`"user_id":"${ID}"`), `the row must be bound to the session id: ${upserts[0]}`);
  assert.ok(
    upserts[0].includes('"summary":"Ürün odaklı yazılım geliştirici"'),
    `the submitted summary must be persisted as plain text: ${upserts[0]}`,
  );
  assert.ok(upserts[0].includes('"phone":null'));
  assert.ok(upserts[0].includes('"job_type_preference":["full_time"]'));
  assert.ok(upserts[0].includes('"workplace_mode_preference":["remote"]'));
  assert.ok(!upserts[0].includes('salary_expectation'));
});

test("malformed repeated profile sections are rejected without throwing or writing", async () => {
  activeCandidate();

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  const state = await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    candidateProfileForm({
      fullName: "Ada Lovelace",
      experience: "{invalid-json",
    }),
  );

  assert.deepEqual(state, { status: "error", message: "invalid" });
  assert.equal(
    fromCalls("candidate_profiles").some((call) =>
      call.ops.some((op) => op.startsWith("upsert:")),
    ),
    false,
  );
});

test("saving a candidate profile never persists raw CV text", async () => {
  activeCandidate();

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  const submittedForm = candidateProfileForm({
    fullName: "Ada Lovelace",
    headline: "",
    skillsText: "",
    cvFullText: "PRIVATE RAW CV CONTENT MUST NOT BE STORED",
  });
  const state = await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    submittedForm,
  );

  assert.equal(state.status, "success");
  const upserts = fromCalls("candidate_profiles").flatMap((call) =>
    call.ops.filter((op) => op.startsWith("upsert:")),
  );
  assert.equal(upserts.length, 1);
  assert.doesNotMatch(upserts[0], /cv_full_text|PRIVATE RAW CV CONTENT/i);
});

test("the display name is written to profiles only when it changed", async () => {
  activeCandidate();

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    candidateProfileForm({ fullName: "Grace Hopper", headline: "", skillsText: "" }),
  );

  const profileUpdates = fromCalls("profiles").flatMap((call) => call.ops.filter((op) => op.startsWith("update:")));
  assert.equal(profileUpdates.length, 1, "the changed name must be written once");
  assert.ok(profileUpdates[0].includes(`"display_name":"Grace Hopper"`), profileUpdates[0]);
});

test("an unchanged display name is not written back", async () => {
  activeCandidate();

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    // fakeProfileRow's display_name is "Ada Lovelace".
    candidateProfileForm({ fullName: "Ada Lovelace", headline: "", skillsText: "" }),
  );

  const profileUpdates = fromCalls("profiles").flatMap((call) => call.ops.filter((op) => op.startsWith("update:")));
  assert.deepEqual(profileUpdates, [], "an unchanged name must not produce an UPDATE");
});

// ---------------------------------------------------------------------------
// 2. A database error is surfaced, never reported as success.
// ---------------------------------------------------------------------------

test("a failing profile upsert is reported, not swallowed", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID }), error: null },
      candidate_profiles: { data: null, error: { code: "23514", message: "check violation" } },
    },
  });

  const { saveCandidateProfile } = await import("../../src/features/candidates/actions");
  const state = await saveCandidateProfile(
    { status: "idle", message: "idle" } as never,
    candidateProfileForm({ fullName: "Ada Lovelace", headline: "", skillsText: "" }),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "saveFailed");
});

test("a rejected RPC on publish surfaces a publish failure", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID }), error: null },
      jobs: { data: { company_id: "00000000-0000-4000-8000-0000000000aa" }, error: null },
    },
    rpcs: {
      is_active_company_member: { data: true, error: null },
      publish_approved_job: { data: null, error: { code: "22023", message: "job not approved" } },
    },
  });

  const { publishApprovedJob } = await import("../../src/features/jobs/actions");
  const state = await publishApprovedJob(
    { status: "idle", message: "idle" } as never,
    form({ jobId: ID }),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "publishFailed");
});

test("a 42501 from the RPC is mapped to unauthorized, not to a generic failure", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID }), error: null },
      jobs: { data: { company_id: "00000000-0000-4000-8000-0000000000aa" }, error: null },
    },
    rpcs: {
      is_active_company_member: { data: true, error: null },
      publish_approved_job: { data: null, error: { code: "42501", message: "permission denied" } },
    },
  });

  const { publishApprovedJob } = await import("../../src/features/jobs/actions");
  const state = await publishApprovedJob({ status: "idle", message: "idle" } as never, form({ jobId: ID }));

  assert.equal(state.message, "unauthorized");
});

// ---------------------------------------------------------------------------
// 3. Candidate application history is independent of the unused notification
//    feed. A notification outage must never erase a successfully loaded list.
// ---------------------------------------------------------------------------

test("candidate applications load even when the unused notification RPC fails", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID }), error: null },
    },
    rpcs: {
      list_my_applications: {
        data: [
          {
            application_id: ID,
            job_id: "00000000-0000-4000-8000-000000000002",
            job_title: "Backend Developer",
            job_slug: "backend-developer",
            application_status: "submitted",
            submitted_at: "2026-11-20T08:00:00.000Z",
            first_viewed_at: null,
          },
        ],
        error: null,
      },
      list_my_application_notifications: {
        data: null,
        error: { code: "XX000", message: "notification feed unavailable" },
      },
    },
  });

  const { getMyApplications } = await import("../../src/server/dal/jobs");
  const result = await getMyApplications();

  assert.equal(result.error, false);
  assert.equal(result.applications.length, 1);
  assert.equal(result.applications[0].job_title, "Backend Developer");
  assert.deepEqual(
    rpcNames(),
    ["list_my_applications"],
    "the dashboard must not query an unused notification feed",
  );
});

test("candidate application query failures are distinguishable from an empty history", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID }), error: null },
    },
    rpcs: {
      list_my_applications: {
        data: null,
        error: { code: "XX000", message: "application query unavailable" },
      },
    },
  });

  const { getMyApplications } = await import("../../src/server/dal/jobs");
  const result = await getMyApplications();

  assert.deepEqual(result, { applications: [], error: true });
});

// ---------------------------------------------------------------------------
// 4. Mail is best-effort: a delivery failure never fails the stored write.
// ---------------------------------------------------------------------------

test("a feedback receipt failure does not turn a stored submission into an error", async () => {
  resetBoundary({
    user: undefined,
    rpcs: { submit_feedback: { data: "00000000-0000-4000-8000-0000000000f1", error: null } },
  });
  mailFailures.add("feedback");

  const { submitFeedback } = await import("../../src/features/feedback/actions");
  const state = await submitFeedback(
    { status: "idle", message: "idle" } as never,
    form({ message: "A real problem with the listing filter.", category: "bug", locale: "tr" }),
  );

  // The row is the source of truth; a mail problem must not lose it.
  assert.equal(state.status, "success");
  assert.equal(state.message, "submitted");
});

test("a sales receipt failure does not turn a stored lead into an error", async () => {
  resetBoundary({
    user: undefined,
    rpcs: { submit_sales_lead: { data: "00000000-0000-4000-8000-0000000000f2", error: null } },
  });
  mailFailures.add("sales");

  const { submitSalesLead } = await import("../../src/features/sales/actions");
  const state = await submitSalesLead(
    { status: "idle", message: "idle" } as never,
    form({ companyName: "Acme", email: "lead@example.invalid", locale: "tr" }),
  );

  assert.equal(state.status, "success");
  assert.equal(state.message, "submitted");
});

// ---------------------------------------------------------------------------
// 5. The RPC receives exactly the validated values (no caller id injection).
// ---------------------------------------------------------------------------

test("the feedback RPC receives the caller's message, not a caller-supplied id", async () => {
  resetBoundary({
    user: undefined,
    rpcs: { submit_feedback: { data: "00000000-0000-4000-8000-0000000000f1", error: null } },
  });

  const { submitFeedback } = await import("../../src/features/feedback/actions");
  const data = form({
    message: "The filter drops the district I picked.",
    category: "bug",
    locale: "tr",
    // An attacker-supplied field that the action must ignore.
    user_id: "00000000-0000-4000-8000-00000000dead",
  });
  await submitFeedback({ status: "idle", message: "idle" } as never, data);

  const args = rpcArgs("submit_feedback");
  assert.ok(args, "submit_feedback must be called");
  assert.equal(args._message, "The filter drops the district I picked.");
  assert.ok(
    !Object.keys(args).some((key) => key.includes("user")),
    `the RPC must not receive a user id from the form: ${Object.keys(args).join(", ")}`,
  );
});

// ---------------------------------------------------------------------------
// 6. A malformed request is rejected at the boundary, before any call.
// ---------------------------------------------------------------------------

test("an invalid feedback payload never reaches the database", async () => {
  resetBoundary({ user: undefined });

  const { submitFeedback } = await import("../../src/features/feedback/actions");
  const state = await submitFeedback(
    { status: "idle", message: "idle" } as never,
    form({ message: "", category: "not-a-category", locale: "tr" }),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "invalid");
  assert.deepEqual(rpcNames(), [], "an invalid payload must not reach the RPC");
});


// ---------------------------------------------------------------------------
// 7. Account deletion: session identity -> service-role delete, fail closed.
// ---------------------------------------------------------------------------

test("account deletion targets only the authenticated user and signs out", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ user: fakeAuthUser({ id: ID }) }, {});
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.9" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  const result = await deleteAccount();

  assert.deepEqual(result, { status: "success", message: "success" });
  const deletion = recorded.supabase.find(
    (call) => call.kind === "auth" && call.method === "admin.deleteUser",
  );
  assert.ok(deletion && deletion.kind === "auth", "the service-role delete must run");
  assert.equal(deletion.userId, ID, "the target id must come from the authenticated session");
  assert.ok(
    recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "signOut",
    ),
    "a successful deletion must sign the current session out",
  );
});

test("anonymous callers cannot invoke service-role account deletion", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ user: undefined }, {});
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.12" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  const result = await deleteAccount();

  assert.deepEqual(result, { status: "error", message: "deletionFailed" });
  assert.ok(
    !recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "admin.deleteUser",
    ),
    "an unauthenticated caller must never reach service-role deletion",
  );
});

test("account deletion is rate-limited per origin and authenticated account", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ user: fakeAuthUser({ id: ID }) }, {});
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.13" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.deepEqual(await deleteAccount(), { status: "success", message: "success" });
  }
  assert.deepEqual(await deleteAccount(), { status: "error", message: "rateLimited" });
  assert.equal(
    recorded.supabase.filter(
      (call) => call.kind === "auth" && call.method === "admin.deleteUser",
    ).length,
    3,
    "a fourth attempt must be refused before the service-role delete",
  );
});

test("account deletion fails closed when service-role credentials are absent", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ user: fakeAuthUser({ id: ID }) });
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.10" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  const result = await deleteAccount();

  assert.deepEqual(result, { status: "error", message: "deletionFailed" });
  assert.ok(
    !recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "admin.deleteUser",
    ),
    "deletion must not fall back to an unprivileged or public endpoint",
  );
});

test("account deletion does not report success when retained history blocks the foreign-key delete", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary(
    { user: fakeAuthUser({ id: ID }) },
    { authError: { code: "23503", message: "foreign key restrict" } },
  );
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.11" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  const result = await deleteAccount();

  assert.deepEqual(result, { status: "error", message: "deletionFailed" });
  assert.ok(
    !recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "signOut",
    ),
    "a rejected deletion must not claim that the account was erased",
  );
});


test("account deletion converts an Admin API transport exception into a controlled failure", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ user: fakeAuthUser({ id: ID }) }, { adminDeleteThrows: true });
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.14" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  await assert.doesNotReject(async () => {
    assert.deepEqual(
      await deleteAccount(),
      { status: "error", message: "deletionFailed" },
    );
  });
  assert.ok(
    !recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "signOut",
    ),
    "the session must not be reported signed out when the deletion request failed",
  );
});

test("account deletion converts a session lookup exception into a controlled failure", async () => {
  const { deleteAccountThrottle } = await import("../../src/features/identity/auth-rate-limits");
  deleteAccountThrottle.address.clear();
  deleteAccountThrottle.user.clear();
  resetBoundary({ getUserThrows: true });
  setRequestHeaders({ "cf-connecting-ip": "203.0.113.15" });

  const { deleteAccount } = await import("../../src/features/identity/actions");
  await assert.doesNotReject(async () => {
    assert.deepEqual(
      await deleteAccount(),
      { status: "error", message: "deletionFailed" },
    );
  });
  assert.ok(
    !recorded.supabase.some(
      (call) => call.kind === "auth" && call.method === "admin.deleteUser",
    ),
    "a failed session lookup must not reach the service-role deletion",
  );
});

test("sales lead falls back to the legacy RPC only when marketing consent is false", async () => {
  const { salesLeadRateLimiter } = await import("../../src/features/abuse/limits");
  salesLeadRateLimiter.clear();
  resetBoundary({
    user: undefined,
    rpcs: {
      submit_sales_lead: (args) =>
        "_marketing_consent" in args
          ? {
              data: null,
              error: { code: "PGRST202", message: "consent-aware function is not in the schema cache" },
            }
          : { data: "00000000-0000-4000-8000-0000000000f3", error: null },
    },
  });

  const { submitSalesLead } = await import("../../src/features/sales/actions");
  const state = await submitSalesLead(
    { status: "idle", message: "idle" } as never,
    form({ companyName: "Acme", email: "lead@example.invalid", locale: "tr" }),
  );

  assert.deepEqual(state, { status: "success", message: "submitted" });
  const calls = recorded.supabase.filter(
    (call): call is Extract<RecordedCall, { kind: "rpc" }> =>
      call.kind === "rpc" && call.name === "submit_sales_lead",
  );
  assert.equal(calls.length, 2, "the old signature is attempted only after PGRST202");
  assert.equal(calls[0].args._marketing_consent, false);
  assert.equal("_marketing_consent" in calls[1].args, false);
  assert.ok(calls[1].headers?.["x-client-ip"], "the legacy call must preserve DB IP throttling");
});

test("sales lead never drops an affirmative marketing consent when the consent-aware RPC is missing", async () => {
  const { salesLeadRateLimiter } = await import("../../src/features/abuse/limits");
  salesLeadRateLimiter.clear();
  resetBoundary({
    user: undefined,
    rpcs: {
      submit_sales_lead: {
        data: null,
        error: { code: "PGRST202", message: "consent-aware function is not in the schema cache" },
      },
    },
  });

  const { submitSalesLead } = await import("../../src/features/sales/actions");
  const state = await submitSalesLead(
    { status: "idle", message: "idle" } as never,
    form({
      companyName: "Acme",
      email: "lead@example.invalid",
      locale: "tr",
      marketingConsent: "true",
    }),
  );

  assert.deepEqual(state, { status: "error", message: "consentUnavailable" });
  const calls = recorded.supabase.filter(
    (call) => call.kind === "rpc" && call.name === "submit_sales_lead",
  );
  assert.equal(calls.length, 1, "no legacy RPC may discard affirmative consent");
  assert.deepEqual(recorded.mail, []);
});

test("sales lead does not retry a non-schema RPC error through the legacy signature", async () => {
  const { salesLeadRateLimiter } = await import("../../src/features/abuse/limits");
  salesLeadRateLimiter.clear();
  resetBoundary({
    user: undefined,
    rpcs: {
      submit_sales_lead: {
        data: null,
        error: { code: "23514", message: "validation constraint failed" },
      },
    },
  });

  const { submitSalesLead } = await import("../../src/features/sales/actions");
  const state = await submitSalesLead(
    { status: "idle", message: "idle" } as never,
    form({ companyName: "Acme", email: "lead@example.invalid", locale: "tr" }),
  );

  assert.deepEqual(state, { status: "error", message: "failed" });
  const calls = recorded.supabase.filter(
    (call) => call.kind === "rpc" && call.name === "submit_sales_lead",
  );
  assert.equal(calls.length, 1, "only missing-function errors permit the compatibility fallback");
});
