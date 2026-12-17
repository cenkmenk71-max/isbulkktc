import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  recorded,
  resetBoundary,
  type SupabaseCall,
} from "./support/harness";

installBoundaryMocks();

/**
 * The job-moderation lifecycle, exercised through the real action bodies.
 *
 * `tests/unit/jobs-schemas.test.ts` proves the Zod shapes parse and
 * `tests/integration/authorization-boundary` proves an anonymous caller is
 * refused. Neither ever runs the *signed-in* body, so five shipped guards had no
 * test that could turn red:
 *
 *  - `saveJobDraft` checks company membership *before* it writes and refuses to
 *    move a draft into a company the caller does not own. Getting the order
 *    wrong would let a non-member insert a listing.
 *  - `submitJobForReview` / `publishApprovedJob` re-derive the company from the
 *    job id and re-check membership, then map `42501` to `unauthorized` rather
 *    than a generic failure.
 *  - `publishApprovedJob` treats the "listing is live" mail as best-effort: a
 *    send failure must not turn a successful publication into an error.
 *  - `saveJobPackage` / `assignCompanyJobPackage` / `reviewJob` gate on the
 *    `platform_admin` role *before* the admin RPC.
 *
 * The assertion is not only the returned state; it is the recorded boundary
 * calls. "Returned `unauthorized`" is worthless if the action already reached
 * the RPC, so every refusal also asserts the protected call never happened.
 */

const USER = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const JOB = "00000000-0000-4000-8000-0000000000b1";
const COMPANY = "00000000-0000-4000-8000-0000000000c1";
const CREATOR = "00000000-0000-4000-8000-0000000000e1";
const PACKAGE = "00000000-0000-4000-8000-0000000000d1";

function form(values: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const actions = () => import("@/features/jobs/actions");

/** RPC calls by name, in order. */
function rpcCalls(name?: string) {
  return recorded.supabase.filter(
    (call): call is Extract<SupabaseCall, { kind: "rpc" }> =>
      call.kind === "rpc" && (name === undefined || call.name === name),
  );
}

function fromCalls(table: string) {
  return recorded.supabase.filter(
    (call): call is Extract<SupabaseCall, { kind: "from" }> =>
      call.kind === "from" && call.table === table,
  );
}

function signedIn(script: Parameters<typeof resetBoundary>[0] = {}) {
  resetBoundary({
    user: fakeAuthUser({ id: USER }),
    ...script,
    // A signed-in session always needs the profile row; a per-test `tables`
    // entry for another table must not drop it.
    tables: {
      profiles: { data: fakeProfileRow({ id: USER }), error: null },
      ...script.tables,
    },
  });
}

/** `is_active_company_member` returns a bare boolean, not a row. */
const memberRpc = (isMember: boolean) => ({
  is_active_company_member: { data: isMember, error: null },
});

function validDraftForm(overrides: Record<string, string> = {}): FormData {
  return form({
    companyId: COMPANY,
    title: "Kıdemli Ürün Tasarımcısı",
    slug: "kidemli-urun-tasarimcisi",
    summary: "Fintech ekibimiz için deneyimli bir ürün tasarımcısı arıyoruz.",
    description:
      "Ürün ekibimizde uçtan uca tasarım sürecini yürütecek, araştırmadan teslime kadar sorumluluk alacak bir takım arkadaşı arıyoruz.",
    jobType: "full_time",
    workplaceMode: "on_site",
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// saveJobDraft — the membership gate and the insert/update split
// ---------------------------------------------------------------------------

test("saveJobDraft refuses a non-member before it touches the jobs table", async () => {
  signedIn({ rpcs: memberRpc(false) });

  const { saveJobDraft } = await actions();
  const state = await saveJobDraft(
    { status: "idle", message: "idle" },
    validDraftForm(),
  );

  assert.equal(state.message, "unauthorized");
  // Membership is checked first; a non-member must never reach the write.
  assert.deepEqual(fromCalls("jobs"), []);
});

test("saveJobDraft rejects a malformed draft before the membership check", async () => {
  signedIn({ rpcs: memberRpc(true) });

  const { saveJobDraft } = await actions();
  const state = await saveJobDraft(
    { status: "idle", message: "idle" },
    validDraftForm({ slug: "Not A Slug" }),
  );

  assert.equal(state.message, "invalid");
  assert.deepEqual(rpcCalls("is_active_company_member"), []);
  assert.deepEqual(fromCalls("jobs"), []);
});

test("saveJobDraft inserts a new draft and returns the generated id", async () => {
  signedIn({
    rpcs: memberRpc(true),
    tables: { jobs: { data: { id: JOB }, error: null } },
  });

  const { saveJobDraft } = await actions();
  const state = await saveJobDraft(
    { status: "idle", message: "idle" },
    validDraftForm(),
  );

  assert.deepEqual(state, { status: "success", message: "saved", jobId: JOB });
  const jobs = fromCalls("jobs");
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].ops[0], /^insert:/);
  // The company comes from the parsed form, not from the caller.
  assert.match(jobs[0].ops[0], new RegExp(`"company_id":"${COMPANY}"`));
});

test("saveJobDraft updates a draft only when the caller owns its company", async () => {
  signedIn({
    rpcs: memberRpc(true),
    tables: {
      // The lookup (`select company_id`) and the write (`update …`) hit the same
      // table, so the scenario is bound to the operation, not to the table.
      jobs: (ops) =>
        ops[0].startsWith("select:")
          ? { data: { company_id: COMPANY }, error: null }
          : { data: { id: JOB }, error: null },
    },
  });

  const { saveJobDraft } = await actions();
  const state = await saveJobDraft(
    { status: "idle", message: "idle" },
    validDraftForm({ jobId: JOB }),
  );

  assert.deepEqual(state, { status: "success", message: "saved", jobId: JOB });
  const jobs = fromCalls("jobs");
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].ops[0], /^update:/);
});

test("saveJobDraft refuses to move a draft into another company", async () => {
  signedIn({
    rpcs: memberRpc(true),
    tables: { jobs: { data: { company_id: OTHER }, error: null } },
  });

  const { saveJobDraft } = await actions();
  const state = await saveJobDraft(
    { status: "idle", message: "idle" },
    validDraftForm({ jobId: JOB }),
  );

  assert.equal(state.message, "unauthorized");
  // The only `jobs` access is the ownership lookup; nothing was written.
  const jobs = fromCalls("jobs");
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].ops[0], /^select:/);
});

test("saveJobDraft maps a row-level refusal to unauthorized and a generic one to saveFailed", async () => {
  const cases: [string, string][] = [
    ["42501", "unauthorized"],
    ["PGRST116", "unauthorized"],
    ["XX000", "saveFailed"],
  ];

  for (const [code, expected] of cases) {
    signedIn({
      rpcs: memberRpc(true),
      tables: { jobs: { data: null, error: { code } } },
    });

    const { saveJobDraft } = await actions();
    const state = await saveJobDraft(
      { status: "idle", message: "idle" },
      validDraftForm(),
    );
    assert.equal(state.message, expected, `write error ${code}`);
  }
});

// ---------------------------------------------------------------------------
// submitJobForReview — the re-derived company and the RPC mapping
// ---------------------------------------------------------------------------

test("submitJobForReview refuses an unknown job or a non-member before the review RPC", async () => {
  signedIn({ rpcs: memberRpc(true), tables: { jobs: { data: null, error: null } } });
  const { submitJobForReview } = await actions();
  let state = await submitJobForReview({ status: "idle", message: "idle" }, validDraftForm({ jobId: JOB }));
  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("submit_job_for_review"), []);

  signedIn({
    rpcs: memberRpc(false),
    tables: { jobs: { data: { company_id: COMPANY }, error: null } },
  });
  state = await submitJobForReview({ status: "idle", message: "idle" }, validDraftForm({ jobId: JOB }));
  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("submit_job_for_review"), []);
});

test("submitJobForReview persists the current form values before the review RPC", async () => {
  signedIn({
    rpcs: { ...memberRpc(true), submit_job_for_review: { data: null, error: null } },
    tables: {
      jobs: (ops) => ops.some((operation) => operation.startsWith("update:"))
        ? { data: { id: JOB }, error: null }
        : { data: { company_id: COMPANY }, error: null },
    },
  });

  const { submitJobForReview } = await actions();
  const state = await submitJobForReview(
    { status: "idle", message: "idle" },
    validDraftForm({ jobId: JOB, title: "Updated Senior Operations Manager" }),
  );

  assert.deepEqual(state, { status: "success", message: "submitted", jobId: JOB });
  const update = fromCalls("jobs").find((call) => call.ops.some((operation) => operation.startsWith("update:")));
  assert.ok(update);
  assert.ok(update.ops.some((operation) => operation.includes("Updated Senior Operations Manager")));
  assert.deepEqual(rpcCalls("submit_job_for_review")[0].args, { _job_id: JOB });
});

test("submitJobForReview preserves a newly created draft id when review submission fails", async () => {
  signedIn({
    rpcs: { ...memberRpc(true), submit_job_for_review: { data: null, error: { code: "22023" } } },
    tables: {
      jobs: (ops) => ops.some((operation) => operation.startsWith("insert:"))
        ? { data: { id: JOB }, error: null }
        : { data: { company_id: COMPANY }, error: null },
    },
  });

  const { submitJobForReview } = await actions();
  const state = await submitJobForReview({ status: "idle", message: "idle" }, validDraftForm({ jobId: "" }));
  assert.equal(state.status, "error");
  assert.equal(state.message, "submitFailed");
  assert.equal(state.jobId, JOB);
  assert.equal(fromCalls("jobs").filter((call) => call.ops.some((operation) => operation.startsWith("insert:"))).length, 1);
});

test("submitJobForReview maps review RPC errors after persisting the draft", async () => {
  const cases: [string, string][] = [["42501", "unauthorized"], ["22023", "submitFailed"], ["XX000", "submitFailed"]];
  for (const [code, expected] of cases) {
    signedIn({
      rpcs: { ...memberRpc(true), submit_job_for_review: { data: null, error: { code } } },
      tables: {
        jobs: (ops) => ops.some((operation) => operation.startsWith("update:"))
          ? { data: { id: JOB }, error: null }
          : { data: { company_id: COMPANY }, error: null },
      },
    });
    const { submitJobForReview } = await actions();
    const state = await submitJobForReview({ status: "idle", message: "idle" }, validDraftForm({ jobId: JOB }));
    assert.equal(state.message, expected, "RPC code " + code);
    assert.equal(state.jobId, JOB);
  }
});

// ---------------------------------------------------------------------------
// Publication is withheld while per-listing duration and pricing are unresolved.
// ---------------------------------------------------------------------------

test("approved listings do not expose an employer publish action before the per-listing entitlement contract is implemented", async () => {
  const availableActions = await actions();
  assert.equal("publishApprovedJob" in availableActions, false);
});

// ---------------------------------------------------------------------------
// saveJobPackage — the platform_admin gate
// ---------------------------------------------------------------------------

test("saveJobPackage refuses a non-admin before the admin RPC", async () => {
  signedIn({ rpcs: { has_platform_role: { data: false, error: null } } });

  const { saveJobPackage } = await actions();
  const state = await saveJobPackage(
    { status: "idle", message: "idle" },
    form({
      code: "starter",
      displayName: "Başlangıç",
      maxActiveJobs: "3",
      jobDurationDays: "30",
      isActive: "true",
    }),
  );

  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("admin_save_job_package"), []);
});

test("saveJobPackage calls the admin RPC and revalidates both package pages", async () => {
  signedIn({
    rpcs: {
      has_platform_role: { data: true, error: null },
      admin_save_job_package: { data: null, error: null },
    },
  });

  const { saveJobPackage } = await actions();
  const state = await saveJobPackage(
    { status: "idle", message: "idle" },
    form({
      code: "starter",
      displayName: "Başlangıç",
      maxActiveJobs: "3",
      jobDurationDays: "30",
      isActive: "true",
    }),
  );

  assert.deepEqual(state, { status: "success", message: "saved" });
  const calls = rpcCalls("admin_save_job_package");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args._code, "starter");
  assert.equal(calls[0].args._max_active_jobs, 3);
  assert.equal(calls[0].args._is_active, true);
  // `tr` is the default locale, so the prefix is empty.
  assert.deepEqual(recorded.revalidated, ["/admin/packages", "/packages"]);
});

test("saveJobPackage maps a duplicate code to invalid", async () => {
  signedIn({
    rpcs: {
      has_platform_role: { data: true, error: null },
      admin_save_job_package: { data: null, error: { code: "23505" } },
    },
  });

  const { saveJobPackage } = await actions();
  const state = await saveJobPackage(
    { status: "idle", message: "idle" },
    form({
      code: "starter",
      displayName: "Başlangıç",
      maxActiveJobs: "3",
      jobDurationDays: "30",
      isActive: "true",
    }),
  );

  assert.equal(state.message, "invalid");
});

// ---------------------------------------------------------------------------
// assignCompanyJobPackage — the computed expiry
// ---------------------------------------------------------------------------

test("assignCompanyJobPackage computes expires_at from the duration", async () => {
  signedIn({
    rpcs: {
      has_platform_role: { data: true, error: null },
      admin_assign_company_job_package: { data: null, error: null },
    },
  });

  const before = Date.now();
  const { assignCompanyJobPackage } = await actions();
  const state = await assignCompanyJobPackage(
    { status: "idle", message: "idle" },
    form({ companyId: COMPANY, packageId: PACKAGE, durationDays: "30" }),
  );

  assert.deepEqual(state, { status: "success", message: "assigned" });
  const calls = rpcCalls("admin_assign_company_job_package");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args._company_id, COMPANY);
  assert.equal(calls[0].args._package_id, PACKAGE);
  const expiresAt = new Date(calls[0].args._expires_at as string).getTime();
  const expected = 30 * 24 * 60 * 60 * 1000;
  assert.ok(
    Math.abs(expiresAt - before - expected) < 60_000,
    "expiry should be ~30 days from now",
  );
});

test("assignCompanyJobPackage passes a null expiry when no duration is given", async () => {
  signedIn({
    rpcs: {
      has_platform_role: { data: true, error: null },
      admin_assign_company_job_package: { data: null, error: null },
    },
  });

  const { assignCompanyJobPackage } = await actions();
  const state = await assignCompanyJobPackage(
    { status: "idle", message: "idle" },
    form({ companyId: COMPANY, packageId: PACKAGE, durationDays: "" }),
  );

  assert.deepEqual(state, { status: "success", message: "assigned" });
  assert.equal(rpcCalls("admin_assign_company_job_package")[0].args._expires_at, null);
});

test("assignCompanyJobPackage refuses a non-admin", async () => {
  signedIn({ rpcs: { has_platform_role: { data: false, error: null } } });

  const { assignCompanyJobPackage } = await actions();
  const state = await assignCompanyJobPackage(
    { status: "idle", message: "idle" },
    form({ companyId: COMPANY, packageId: PACKAGE, durationDays: "30" }),
  );

  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("admin_assign_company_job_package"), []);
});

// ---------------------------------------------------------------------------
// reviewJob — the moderation gate and the note requirement
// ---------------------------------------------------------------------------

test("reviewJob refuses a non-admin before the RPC", async () => {
  signedIn({ rpcs: { has_platform_role: { data: false, error: null } } });

  const { reviewJob } = await actions();
  const state = await reviewJob(
    { status: "idle", message: "idle" },
    form({ jobId: JOB, decision: "approved" }),
  );

  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("review_job"), []);
});

test("reviewJob rejects a rejection without a reason before the RPC", async () => {
  signedIn({ rpcs: { has_platform_role: { data: true, error: null } } });

  const { reviewJob } = await actions();
  const state = await reviewJob(
    { status: "idle", message: "idle" },
    form({ jobId: JOB, decision: "rejected", reviewNote: "" }),
  );

  assert.equal(state.message, "invalid");
  assert.deepEqual(rpcCalls("review_job"), []);
});

test("reviewJob refuses an AAL1 platform admin before the moderation RPC", async () => {
  signedIn({
    assuranceLevel: "aal1",
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: {
      has_platform_role: { data: true, error: null },
    },
  });

  const { reviewJob } = await actions();
  const state = await reviewJob(
    { status: "idle", message: "idle" },
    form({ jobId: JOB, decision: "approved" }),
  );

  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("review_job"), []);
});

test("reviewJob sends the decision and note to the RPC for an MFA-verified admin", async () => {
  signedIn({
    assuranceLevel: "aal2",
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: {
      has_platform_role: { data: true, error: null },
      review_job: { data: null, error: null },
    },
  });

  const { reviewJob } = await actions();
  const state = await reviewJob(
    { status: "idle", message: "idle" },
    form({ jobId: JOB, decision: "rejected", reviewNote: "Eksik maaş bilgisi." }),
  );

  assert.deepEqual(state, { status: "success", message: "reviewed" });
  const calls = rpcCalls("review_job");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, {
    _job_id: JOB,
    _decision: "rejected",
    _review_note: "Eksik maaş bilgisi.",
  });
});

test("reviewJob maps 22023 to reviewFailed", async () => {
  signedIn({
    assuranceLevel: "aal2",
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: {
      has_platform_role: { data: true, error: null },
      review_job: { data: null, error: { code: "22023" } },
    },
  });

  const { reviewJob } = await actions();
  const state = await reviewJob(
    { status: "idle", message: "idle" },
    form({ jobId: JOB, decision: "approved" }),
  );

  assert.equal(state.message, "reviewFailed");
});


// ---------------------------------------------------------------------------
// Bulk admin moderation — Server Action validation and role/MFA boundary
// ---------------------------------------------------------------------------

function jobsJsonForm(jobs: Array<Record<string, unknown>>): FormData {
  return form({ jobsJson: JSON.stringify(jobs) });
}

function appendJobIds(values: string[]): FormData {
  const data = new FormData();
  for (const id of values) data.append("jobIds", id);
  return data;
}

function aal2AdminScript() {
  return {
    assuranceLevel: "aal2" as const,
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: { has_platform_role: { data: true, error: null } },
  };
}

test("bulkReviewJobs requires an MFA-verified platform administrator before the RPC", async () => {
  signedIn({
    assuranceLevel: "aal1",
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: { has_platform_role: { data: true, error: null } },
  });
  const { bulkReviewJobs } = await actions();
  const data = appendJobIds([JOB]);
  data.set("decision", "approved");
  const state = await bulkReviewJobs(
    { status: "idle", message: "idle" },
    data,
  );
  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("admin_bulk_review_jobs"), []);
});

test("bulkReviewJobs validates rejection notes before contacting Supabase", async () => {
  signedIn(aal2AdminScript());
  const { bulkReviewJobs } = await actions();
  const data = appendJobIds([JOB]);
  data.set("decision", "rejected");
  data.set("reviewNote", "   ");
  const state = await bulkReviewJobs({ status: "idle", message: "idle" }, data);
  assert.equal(state.message, "invalid");
  assert.deepEqual(rpcCalls("admin_bulk_review_jobs"), []);
});

test("bulkReviewJobs sends one atomic selection to the AAL2-only RPC", async () => {
  const secondJob = "00000000-0000-4000-8000-0000000000b2";
  signedIn({
    ...aal2AdminScript(),
    rpcs: {
      ...aal2AdminScript().rpcs,
      admin_bulk_review_jobs: { data: 2, error: null },
    },
  });
  const { bulkReviewJobs } = await actions();
  const data = appendJobIds([JOB, secondJob]);
  data.set("decision", "approved");
  data.set("reviewNote", "Kontroller tamamlandı.");
  const state = await bulkReviewJobs({ status: "idle", message: "idle" }, data);
  assert.deepEqual(state, { status: "success", message: "bulkReviewed", count: 2 });
  assert.deepEqual(rpcCalls("admin_bulk_review_jobs")[0].args, {
    _job_ids: [JOB, secondJob],
    _decision: "approved",
    _review_note: "Kontroller tamamlandı.",
  });
});

test("bulkDeletePendingJobs requires AAL2 before the deletion RPC", async () => {
  signedIn({
    assuranceLevel: "aal1",
    tables: { user_roles: { data: { role: "platform_admin" }, error: null } },
    rpcs: { has_platform_role: { data: true, error: null } },
  });
  const { bulkDeletePendingJobs } = await actions();
  const state = await bulkDeletePendingJobs(
    { status: "idle", message: "idle" },
    appendJobIds([JOB]),
  );
  assert.equal(state.message, "unauthorized");
  assert.deepEqual(rpcCalls("admin_bulk_delete_pending_jobs"), []);
});

test("bulkDeletePendingJobs returns the number of atomically deleted listings", async () => {
  signedIn({
    ...aal2AdminScript(),
    rpcs: {
      ...aal2AdminScript().rpcs,
      admin_bulk_delete_pending_jobs: { data: 1, error: null },
    },
  });
  const { bulkDeletePendingJobs } = await actions();
  const state = await bulkDeletePendingJobs(
    { status: "idle", message: "idle" },
    appendJobIds([JOB]),
  );
  assert.deepEqual(state, { status: "success", message: "bulkDeleted", count: 1 });
  assert.deepEqual(rpcCalls("admin_bulk_delete_pending_jobs")[0].args, {
    _job_ids: [JOB],
  });
});

test("adminBulkCreateJobs creates manual platform listings only after AAL2", async () => {
  signedIn({
    ...aal2AdminScript(),
    rpcs: {
      ...aal2AdminScript().rpcs,
      admin_bulk_create_jobs: { data: 1, error: null },
    },
  });
  const { adminBulkCreateJobs } = await actions();
  const state = await adminBulkCreateJobs(
    { status: "idle", message: "idle" },
    jobsJsonForm([{
      companyId: COMPANY,
      title: "Kıdemli Ürün Tasarımcısı",
      summary: "Fintech ekibimiz için deneyimli ürün tasarımcısı arıyoruz.",
      description: "Ürün ekibimizde araştırmadan teslimata kadar tasarım süreçlerini yürütecek uzman arıyoruz.",
      requirements: "Ürün tasarımı deneyimi.",
      responsibilities: "Tasarım kararlarını ekiplerle yürütmek.",
      jobType: "full_time",
      workplaceMode: "hybrid",
      district: "Girne",
      applicationContactEmail: "ik@example.com",
    }]),
  );
  assert.deepEqual(state, { status: "success", message: "bulkCreated", count: 1 });
  const call = rpcCalls("admin_bulk_create_jobs")[0];
  const submittedJobs = call.args._jobs as Array<Record<string, unknown>>;
  assert.equal(submittedJobs[0].slug, "kidemli-urun-tasarimcisi");
  assert.equal(submittedJobs[0].companyId, COMPANY);
  assert.equal(submittedJobs[0].applicationContactEmail, "ik@example.com");
});

test("adminBulkCreateJobs rejects malformed or oversized imports before authentication", async () => {
  signedIn();
  const { adminBulkCreateJobs } = await actions();
  const invalid = await adminBulkCreateJobs(
    { status: "idle", message: "idle" },
    form({ jobsJson: "{not json" }),
  );
  assert.equal(invalid.message, "invalid");
  assert.deepEqual(rpcCalls("admin_bulk_create_jobs"), []);
  const tooMany = await adminBulkCreateJobs(
    { status: "idle", message: "idle" },
    jobsJsonForm(Array.from({ length: 26 }, (_, index) => ({
      companyId: COMPANY,
      title: `Job title number ${index}`,
      summary: "A sufficiently long summary for this imported listing.",
      description: "A sufficiently long description for this imported platform job listing.",
      jobType: "full_time",
      workplaceMode: "on_site",
    }))),
  );
  assert.equal(tooMany.message, "invalid");
  assert.deepEqual(rpcCalls("admin_bulk_create_jobs"), []);
});

// ---------------------------------------------------------------------------
// Employer ownership and moderation queue boundaries
// ---------------------------------------------------------------------------

test("employer listing page filters imports and uses stable descending keyset pagination", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    company_id: COMPANY,
    created_at: new Date(Date.parse("2026-11-20T10:00:00.000Z") - index * 1000).toISOString(),
  }));
  signedIn({
    rpcs: memberRpc(true),
    tables: { jobs: { data: rows, error: null } },
  });

  const { getCompanyJobsPage } = await import("../../src/server/dal/jobs");
  const firstPage = await getCompanyJobsPage(COMPANY);

  assert.equal(firstPage.jobs.length, 50);
  assert.deepEqual(firstPage.nextCursor, {
    createdAt: rows[49].created_at,
    id: rows[49].id,
  });

  const jobsQuery = fromCalls("jobs").at(-1);
  assert.ok(jobsQuery);
  assert.ok(
    jobsQuery.ops.some((operation) =>
      operation.includes("publication_source") && operation.includes("platform"),
    ),
    "source-site imports must never appear in an employer's editable listing collection",
  );
  assert.ok(jobsQuery.ops.some((operation) => operation.includes("limit:51")));

  await getCompanyJobsPage(COMPANY, {
    afterCreatedAt: firstPage.nextCursor!.createdAt,
    afterId: firstPage.nextCursor!.id,
  });
  const nextPageQuery = fromCalls("jobs").at(-1);
  assert.ok(nextPageQuery);
  assert.ok(
    nextPageQuery.ops.some((operation) =>
      operation.includes("created_at.lt") && operation.includes("id.lt"),
    ),
    "descending pagination must resume strictly before the previous page cursor",
  );
});

test("moderation queue uses stable keyset pagination and excludes imported source listings", async () => {
  const timestamp = "2026-11-20T10:00:00.000Z";
  const rows = Array.from({ length: 51 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    company_id: COMPANY,
    created_by: CREATOR,
    created_at: new Date(Date.parse(timestamp) + index * 1000).toISOString(),
  }));
  signedIn({
    rpcs: {
      has_platform_role: { data: true, error: null },
      admin_get_job_moderation_context: {
        data: rows.map((row) => ({
          job_id: row.id,
          creator_display_name: "Job Owner",
          company_verification_status: "verified",
        })),
        error: null,
      },
    },
    tables: {
      user_roles: { data: { role: "platform_admin" }, error: null },
      jobs: { data: rows, count: 51, error: null },
      companies: { data: [{ id: COMPANY, name: "Acme" }], error: null },
    },
  });

  const { getPendingJobsForReview } = await import("../../src/server/dal/jobs");
  const firstPage = await getPendingJobsForReview();

  assert.equal(firstPage.jobs.length, 50);
  assert.equal(firstPage.totalCount, 51, "the exact queue count must include rows beyond the current keyset page");
  assert.deepEqual(firstPage.nextCursor, {
    createdAt: rows[49].created_at,
    id: rows[49].id,
  });
  assert.equal(firstPage.companyNames[COMPANY], "Acme");
  assert.equal(firstPage.creatorNames[rows[0].id], "Job Owner");
  assert.equal(firstPage.companyVerificationStatuses[rows[0].id], "verified");

  const query = fromCalls("jobs").at(-1);
  assert.ok(query);
  assert.ok(query.ops.some((operation) => operation.includes("limit:51")));
  assert.ok(
    query.ops.some((operation) =>
      operation.includes("publication_source") && operation.includes("platform"),
    ),
  );

  await getPendingJobsForReview({
    afterCreatedAt: firstPage.nextCursor!.createdAt,
    afterId: firstPage.nextCursor!.id,
  });
  const secondPageQuery = fromCalls("jobs").at(-1);
  assert.ok(secondPageQuery);
  assert.ok(
    secondPageQuery.ops.some((operation) =>
      operation.includes("created_at.gt") && operation.includes("id.gt"),
    ),
    "the next page must resume strictly after the last stable cursor",
  );

  const filtered = await getPendingJobsForReview({ query: "Designer" });
  assert.equal(filtered.totalCount, 51);
  const queueCalls = fromCalls("jobs");
  assert.ok(queueCalls.some((call) =>
    call.ops.some((operation) => operation.includes("ilike:title") && operation.includes("Designer")),
  ), "title search must filter the moderation queue");
  assert.ok(queueCalls.some((call) =>
    call.ops.some((operation) => operation.includes("count") && operation.includes("head")),
  ), "the queue summary count must be calculated independently from the page cursor");
});

test("getJobCompanyId refuses source-site imports as employer-owned records", async () => {
  resetBoundary({ tables: { jobs: { data: null, error: null } } });

  const { getJobCompanyId } = await import("../../src/server/dal/jobs");
  assert.equal(await getJobCompanyId(JOB), null);

  const query = fromCalls("jobs").at(-1);
  assert.ok(query);
  assert.ok(
    query.ops.some((operation) =>
      operation.includes("publication_source") && operation.includes("platform"),
    ),
    "write actions must re-derive ownership only from platform-created jobs",
  );
});
