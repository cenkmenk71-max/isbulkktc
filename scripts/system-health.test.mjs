import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CI_AGGREGATOR_CHECKS,
  CRON_CADENCE_MINUTES,
  HEALTH_WORKFLOW,
  classifyCronFreshness,
  classifyDeployFreshness,
  classifyProductionProbe,
  classifyRedRuns,
  classifySupabaseToken,
  classifyTokenProbe,
  cronRetentionFinding,
  deployEvidenceFinding,
  deployFreshnessFinding,
  duplicateConstraintFinding,
  failingWorkflows,
  isDeploymentDisabled,
  isRedCheck,
  isUnresolvedMergeState,
  migrationRegistryAudit,
  migrationRegistryFinding,
  newestRunPerWorkflow,
  queueGlobalGates,
  redPullRequests,
  redRunsOnMain,
  redWorkflowsOnMain,
  resolveDeployEvidence,
  stuckPullRequests,
  supabaseTokenProblem,
} from "./system-health-core.mjs";

// The bug this guards: `system-health.mjs` asked GitHub for one named workflow
// (`isbulkktc CI`). #375 removed that workflow's `push` trigger, so the query
// returned the last run that ever happened and kept answering "green" while the
// workflow that *does* run on push (`Verify production deployment`) was red.
// The check must read the branch, not a workflow name it cannot keep in step.

test("the newest run per workflow wins, whatever order GitHub returns", () => {
  const newest = newestRunPerWorkflow([
    { name: "B", status: "completed", conclusion: "failure", createdAt: "2026-01-01T00:00:00Z" },
    { name: "A", status: "completed", conclusion: "success", createdAt: "2026-01-02T00:00:00Z" },
    { name: "B", status: "completed", conclusion: "success", createdAt: "2026-01-03T00:00:00Z" },
  ]);
  assert.equal(newest.get("A").conclusion, "success");
  assert.equal(newest.get("B").conclusion, "success");
});

test("a workflow still running is not judged", () => {
  const newest = newestRunPerWorkflow([
    { name: "Gate", status: "in_progress", conclusion: null, createdAt: "2026-01-02T00:00:00Z" },
    { name: "Gate", status: "completed", conclusion: "success", createdAt: "2026-01-01T00:00:00Z" },
  ]);
  assert.equal(newest.get("Gate").conclusion, "success");
});

test("a run with no name is ignored rather than crashing", () => {
  const newest = newestRunPerWorkflow([
    { status: "completed", conclusion: "failure", createdAt: "2026-01-02T00:00:00Z" },
    { name: "Gate", status: "completed", conclusion: "success", createdAt: "2026-01-01T00:00:00Z" },
  ]);
  assert.deepEqual([...newest.keys()], ["Gate"]);
});

test("only a failed newest run is reported", () => {
  const failing = failingWorkflows([
    { name: "Verify production deployment", status: "completed", conclusion: "failure", createdAt: "2026-01-02T00:00:00Z" },
    { name: "isbulkktc CI", status: "completed", conclusion: "success", createdAt: "2026-01-02T00:00:00Z" },
  ]);
  assert.deepEqual(failing, ["Verify production deployment"]);
});

test("a cancelled run is a superseded push, not a broken gate", () => {
  // Back-to-back merges cancel the older verify run on purpose; calling that a
  // failure would cry wolf on every merge.
  assert.deepEqual(
    failingWorkflows([
      { name: "Verify production deployment", status: "completed", conclusion: "cancelled", createdAt: "2026-01-02T00:00:00Z" },
    ]),
    [],
  );
});

test("an older failure is forgiven once a newer run on the same workflow is green", () => {
  assert.deepEqual(
    failingWorkflows([
      { name: "Gate", status: "completed", conclusion: "failure", createdAt: "2026-01-01T00:00:00Z" },
      { name: "Gate", status: "completed", conclusion: "success", createdAt: "2026-01-02T00:00:00Z" },
    ]),
    [],
  );
});

test("no runs is not a failure", () => {
  assert.deepEqual(failingWorkflows([]), []);
  assert.deepEqual(failingWorkflows(undefined), []);
});

// ---------------------------------------------------------------------------
// redWorkflowsOnMain — the check must not read its own failure as "main CI red"
// ---------------------------------------------------------------------------

// The bug this guards: the check runs on a schedule, so a failed run stays the
// newest run of its own name on `main` forever. Reading that back as "main CI
// red" made the gate fail because it had failed — permanently red, and hiding
// the real red (a stale `push`-triggered run) behind its own noise.

test("the health check's own red run is not counted as main CI red", () => {
  assert.deepEqual(
    redWorkflowsOnMain([
      {
        name: "System health",
        status: "completed",
        conclusion: "failure",
        createdAt: "2026-01-02T00:00:00Z",
      },
    ]),
    [],
  );
});

test("a real red workflow is still reported while the health check is red", () => {
  assert.deepEqual(
    redWorkflowsOnMain([
      {
        name: "System health",
        status: "completed",
        conclusion: "failure",
        createdAt: "2026-01-03T00:00:00Z",
      },
      {
        name: "Verify production deployment",
        status: "completed",
        conclusion: "failure",
        createdAt: "2026-01-02T00:00:00Z",
      },
    ]),
    ["Verify production deployment"],
  );
});

test("a green health check does not hide another workflow's red", () => {
  assert.deepEqual(
    redWorkflowsOnMain([
      {
        name: "System health",
        status: "completed",
        conclusion: "success",
        createdAt: "2026-01-03T00:00:00Z",
      },
      {
        name: "isbulkktc CI",
        status: "completed",
        conclusion: "failure",
        createdAt: "2026-01-02T00:00:00Z",
      },
    ]),
    ["isbulkktc CI"],
  );
});

test("the excluded name matches the workflow file, so a rename cannot slip past", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/system-health.yml", import.meta.url),
    "utf8",
  );
  const declared = workflow.match(/^name:\s*(.+?)\s*$/m)?.[1];
  assert.equal(declared, HEALTH_WORKFLOW);
});

// ---------------------------------------------------------------------------
// redRunsOnMain / classifyRedRuns — a 0-job GitHub glitch is not "main CI red"
// ---------------------------------------------------------------------------

// The bug this guards: GitHub's scheduler sometimes reports a scheduled run as
// `failure` without ever starting a job (zero jobs, no logs). Counting that as a
// red on `main` made the gate fail on a GitHub hiccup, and the false red buried a
// real one in the same report. Only a red run that actually ran a job is real.

test("redRunsOnMain keeps the run objects so a job count can be read", () => {
  const redRuns = redRunsOnMain([
    {
      name: "Dispatch web push",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-01-02T00:00:00Z",
      databaseId: 12345,
    },
  ]);
  assert.equal(redRuns.length, 1);
  assert.equal(redRuns[0].name, "Dispatch web push");
  assert.equal(redRuns[0].databaseId, 12345);
});

test("redRunsOnMain still excludes the health check's own workflow", () => {
  const redRuns = redRunsOnMain([
    {
      name: "System health",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-01-02T00:00:00Z",
      databaseId: 1,
    },
    {
      name: "Gate",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-01-01T00:00:00Z",
      databaseId: 2,
    },
  ]);
  assert.deepEqual(
    redRuns.map((run) => run.name),
    ["Gate"],
  );
});

test("a red run with zero jobs is a glitch, not a real failure", () => {
  assert.deepEqual(
    classifyRedRuns([{ name: "Dispatch web push", jobCount: 0 }]),
    { real: [], glitches: ["Dispatch web push"] },
  );
});

test("a red run that started a job is a real failure", () => {
  assert.deepEqual(classifyRedRuns([{ name: "Verify production deployment", jobCount: 1 }]), {
    real: ["Verify production deployment"],
    glitches: [],
  });
});

test("a red run whose job count is unknown stays real, so a red is never dropped", () => {
  // The lookup failed (`null`). Fail-safe: a check must never turn a red into a
  // green just because it could not look.
  assert.deepEqual(classifyRedRuns([{ name: "Gate", jobCount: null }]), {
    real: ["Gate"],
    glitches: [],
  });
  assert.deepEqual(classifyRedRuns([{ name: "Gate" }]), {
    real: ["Gate"],
    glitches: [],
  });
});

test("a real red and a glitch are separated, not merged", () => {
  // This is the point of the whole change: the glitch must not hide the real
  // red, and the real red must still be loud.
  assert.deepEqual(
    classifyRedRuns([
      { name: "Dispatch web push", jobCount: 0 },
      { name: "Verify production deployment", jobCount: 2 },
    ]),
    { real: ["Verify production deployment"], glitches: ["Dispatch web push"] },
  );
});

test("no red runs classifies to nothing on either side", () => {
  assert.deepEqual(classifyRedRuns([]), { real: [], glitches: [] });
  assert.deepEqual(classifyRedRuns(undefined), { real: [], glitches: [] });
});

// The bug this guards: `system-health.mjs` computed the "old PRs" warning with
// `p.mergeStateStatus !== 'CLEAN'`. GitHub computes `mergeStateStatus` lazily,
// so the first read after a push returns `UNKNOWN`; the very same PR reads
// `CLEAN` a moment later. Reading `UNKNOWN` as "not moving" flagged a mergeable
// PR (#493 sat `CLEAN` while the check called it stuck), and a false warning
// buries the real one behind it.

test("a PR whose merge state is UNKNOWN is not called stuck", () => {
  const now = Date.parse("2026-11-10T03:00:00Z");
  const old = new Date(now - 5 * 3600000).toISOString();
  assert.deepEqual(
    stuckPullRequests([{ number: 493, mergeStateStatus: "UNKNOWN", createdAt: old }], { now }),
    [],
  );
});

test("a PR with no merge state at all is not called stuck", () => {
  const now = Date.parse("2026-11-10T03:00:00Z");
  const old = new Date(now - 5 * 3600000).toISOString();
  assert.deepEqual(
    stuckPullRequests(
      [
        { number: 1, mergeStateStatus: null, createdAt: old },
        { number: 2, createdAt: old },
      ],
      { now },
    ),
    [],
  );
});

test("an old PR whose state is known and not CLEAN is stuck", () => {
  const now = Date.parse("2026-11-10T03:00:00Z");
  const old = new Date(now - 5 * 3600000).toISOString();
  const fresh = new Date(now - 1 * 3600000).toISOString();
  const stuck = stuckPullRequests(
    [
      { number: 521, mergeStateStatus: "BLOCKED", createdAt: old },
      { number: 522, mergeStateStatus: "DIRTY", createdAt: old },
      { number: 493, mergeStateStatus: "CLEAN", createdAt: old },
      { number: 999, mergeStateStatus: "BLOCKED", createdAt: fresh },
    ],
    { now },
  );
  assert.deepEqual(stuck.map((p) => p.number), [521, 522]);
});

test("an UNKNOWN PR next to a genuinely stuck one does not hide it", () => {
  const now = Date.parse("2026-11-10T03:00:00Z");
  const old = new Date(now - 5 * 3600000).toISOString();
  const stuck = stuckPullRequests(
    [
      { number: 493, mergeStateStatus: "UNKNOWN", createdAt: old },
      { number: 521, mergeStateStatus: "BLOCKED", createdAt: old },
    ],
    { now },
  );
  assert.deepEqual(stuck.map((p) => p.number), [521]);
});

test("stuckPullRequests tolerates missing input", () => {
  assert.deepEqual(stuckPullRequests(undefined), []);
  assert.deepEqual(stuckPullRequests([null]), []);
});

test("isUnresolvedMergeState is exactly UNKNOWN/null/undefined", () => {
  assert.equal(isUnresolvedMergeState("UNKNOWN"), true);
  assert.equal(isUnresolvedMergeState(null), true);
  assert.equal(isUnresolvedMergeState(undefined), true);
  assert.equal(isUnresolvedMergeState("CLEAN"), false);
  assert.equal(isUnresolvedMergeState("BLOCKED"), false);
  assert.equal(isUnresolvedMergeState("DIRTY"), false);
});

// ---------------------------------------------------------------------------
// redPullRequests — "all moving" was a lie while a queue-global gate was red.
// ---------------------------------------------------------------------------

// The bug this guards: a queue-global gate (one that scans every open PR) went
// red on one PR. Every other open PR then read `BLOCKED`, so nothing could
// merge — yet `system-health` reported "PRs: N open, all moving", because
// `stuckPullRequests` only ages a PR and never looks at *why* it is not CLEAN.
// A red check on a blocked PR is the actionable fact and must be named.

test("isRedCheck reads both check-run and status-context shapes", () => {
  assert.equal(isRedCheck({ conclusion: "FAILURE" }), true);
  assert.equal(isRedCheck({ conclusion: "failure" }), true);
  assert.equal(isRedCheck({ state: "FAILURE" }), true);
  assert.equal(isRedCheck({ state: "error" }), true);
  assert.equal(isRedCheck({ conclusion: "SUCCESS" }), false);
  assert.equal(isRedCheck({ state: "PENDING" }), false);
  assert.equal(isRedCheck({}), false);
  assert.equal(isRedCheck(null), false);
});

test("a cancelled check is a superseded push, not a red gate", () => {
  assert.equal(isRedCheck({ conclusion: "CANCELLED" }), false);
});

test("an old blocked PR with a red check is named, with the gate", () => {
  const red = redPullRequests([
    {
      number: 548,
      mergeStateStatus: "BLOCKED",
      statusCheckRollup: [
        { name: "Static checks", conclusion: "FAILURE" },
        { name: "automate", conclusion: "SUCCESS" },
      ],
    },
  ]);
  assert.deepEqual(red, [{ number: 548, redChecks: ["Static checks"] }]);
});

test("a blocked PR whose checks are all green or pending is not called red", () => {
  assert.deepEqual(
    redPullRequests([
      {
        number: 1,
        mergeStateStatus: "BLOCKED",
        statusCheckRollup: [
          { name: "E2E (1/4)", status: "IN_PROGRESS", conclusion: "" },
          { name: "automate", conclusion: "SUCCESS" },
        ],
      },
    ]),
    [],
  );
});

test("a CLEAN PR with a stale red check is not called blocked", () => {
  assert.deepEqual(
    redPullRequests([
      {
        number: 1,
        mergeStateStatus: "CLEAN",
        statusCheckRollup: [{ name: "Static checks", conclusion: "FAILURE" }],
      },
    ]),
    [],
  );
});

test("a fresh red check is named at once — no age window that hides a freeze", () => {
  assert.deepEqual(
    redPullRequests([
      {
        number: 999,
        mergeStateStatus: "BLOCKED",
        statusCheckRollup: [{ name: "Static checks", conclusion: "FAILURE" }],
      },
    ]),
    [{ number: 999, redChecks: ["Static checks"] }],
  );
});

test("an UNKNOWN merge state is left alone even if a check reads red", () => {
  assert.deepEqual(
    redPullRequests([
      {
        number: 493,
        mergeStateStatus: "UNKNOWN",
        statusCheckRollup: [{ name: "Static checks", conclusion: "FAILURE" }],
      },
    ]),
    [],
  );
});

test("redPullRequests tolerates missing input and unnamed checks", () => {
  assert.deepEqual(redPullRequests(undefined), []);
  assert.deepEqual(redPullRequests([null]), []);
  assert.deepEqual(
    redPullRequests([
      { number: 7, mergeStateStatus: "DIRTY", statusCheckRollup: [{ state: "FAILURE" }] },
    ]),
    [{ number: 7, redChecks: ["(unnamed check)"] }],
  );
});

// ---------------------------------------------------------------------------
// queueGlobalGates — one shared gate red on N PRs is one systemic cause, not N
// unrelated failures. The bug: a whole-queue gate reads every open PR, so one
// PR editing a file it does not own marked that check red on every PR. The
// health check named each PR's red separately and the operator could not see the
// freeze was self-inflicted and single-cause.
// ---------------------------------------------------------------------------

const prWithCheck = (number, check, mergeStateStatus = "BLOCKED") => ({
  number,
  mergeStateStatus,
  statusCheckRollup: [{ name: check, conclusion: "FAILURE" }],
});

test("the same check red on two PRs is named once as a queue-global gate", () => {
  assert.deepEqual(
    queueGlobalGates([
      prWithCheck(555, "Database"),
      prWithCheck(557, "Database"),
    ]),
    [{ check: "Database", prs: [555, 557] }],
  );
});

test("a check red on only one PR is that PR's own failure, not a shared gate", () => {
  assert.deepEqual(queueGlobalGates([prWithCheck(555, "E2E (1/4)")]), []);
});

test("duplicate red checks on one PR do not look like a queue-global gate", () => {
  assert.deepEqual(
    queueGlobalGates([
      {
        number: 555,
        mergeStateStatus: "BLOCKED",
        statusCheckRollup: [
          { name: "E2E (1/4)", conclusion: "FAILURE" },
          { name: "E2E (1/4)", conclusion: "FAILURE" },
        ],
      },
    ]),
    [],
  );
});

test("duplicate check entries do not duplicate a PR in a genuine shared gate", () => {
  assert.deepEqual(
    queueGlobalGates([
      {
        number: 555,
        mergeStateStatus: "BLOCKED",
        statusCheckRollup: [
          { name: "Database", conclusion: "FAILURE" },
          { name: "Database", conclusion: "FAILURE" },
        ],
      },
      prWithCheck(557, "Database"),
    ]),
    [{ check: "Database", prs: [555, 557] }],
  );
});

test("two different checks each red on one PR do not make a queue-global gate", () => {
  assert.deepEqual(
    queueGlobalGates([prWithCheck(555, "Static checks"), prWithCheck(556, "E2E (1/4)")]),
    [],
  );
});

test("a shared gate and a private failure are separated", () => {
  assert.deepEqual(
    queueGlobalGates([
      prWithCheck(555, "Database"),
      prWithCheck(557, "Database"),
      prWithCheck(555, "E2E (1/4)"),
    ]),
    [{ check: "Database", prs: [555, 557] }],
  );
});

test("queueGlobalGates tolerates missing input", () => {
  assert.deepEqual(queueGlobalGates(undefined), []);
  assert.deepEqual(queueGlobalGates([]), []);
});

test("the aggregator job is not named as its own queue-global gate", () => {
  // `Quality, database and E2E` only mirrors its `needs:`; when `Static checks`
  // is red on the queue, the aggregator is red too. Counting both would report
  // one freeze as two gates and point at a job with nothing to fix.
  assert.deepEqual(
    queueGlobalGates([
      prWithCheck(555, "Static checks"),
      prWithCheck(557, "Static checks"),
      prWithCheck(555, "Quality, database and E2E"),
      prWithCheck(557, "Quality, database and E2E"),
    ]),
    [{ check: "Static checks", prs: [555, 557] }],
  );
});

test("the excluded aggregator name matches the workflow file, so a rename cannot slip past", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  for (const name of CI_AGGREGATOR_CHECKS) {
    const job = workflow
      .split(/^  [a-z0-9_-]+:/m)
      .find((block) => block.includes(`name: ${name}`));
    assert.ok(job, `no CI job declares name: ${name}`);
    assert.match(job, /needs:\s*\[/);
  }
});

// ---------------------------------------------------------------------------
// classifyProductionProbe — the site can be *gone* while every GitHub check
// reads green. A red workflow is a symptom; the origin is the evidence.
// ---------------------------------------------------------------------------

// The bug this guards: on 2026-11-10 `isbulkktc.com` answered `402
// DEPLOYMENT_DISABLED` (Vercel account blocked/over quota) to every visitor for
// hours. The health check only named the failing `Dispatch web push` workflow —
// a symptom — and never said the site was down, because none of its checks read
// the origin. The probe must classify the origin's real answer, and the pure
// classifier is what the probe's verdict rests on.

test("a 402 DEPLOYMENT_DISABLED is a hard failure — the site is down", () => {
  const verdict = classifyProductionProbe({
    status: 402,
    vercelError: "DEPLOYMENT_DISABLED",
  });
  assert.equal(verdict.level, "fail");
  assert.match(verdict.detail, /DOWN/);
  assert.match(verdict.detail, /402/);
});

test("a bare 402 fails even without the Vercel header", () => {
  assert.equal(classifyProductionProbe({ status: 402 }).level, "fail");
});

test("the Vercel header alone fails even if the status is 200", () => {
  // The header is Vercel's authoritative marker; trust it over the code.
  assert.equal(
    classifyProductionProbe({ status: 200, vercelError: "deployment_disabled" }).level,
    "fail",
  );
});

test("a 2xx/3xx origin is serving", () => {
  assert.deepEqual(classifyProductionProbe({ status: 200 }), {
    level: "ok",
    detail: "serving (HTTP 200)",
  });
  assert.equal(classifyProductionProbe({ status: 301 }).level, "ok");
  assert.equal(classifyProductionProbe({ status: 308 }).level, "ok");
});

test("a 403 or 429 is the edge blocking the probe — a warning, never a failure", () => {
  // Cloudflare answers datacenter IPs (including CI runners) with 403. Calling
  // that an outage would cry wolf on every probe from CI.
  assert.equal(classifyProductionProbe({ status: 403 }).level, "warn");
  assert.equal(classifyProductionProbe({ status: 429 }).level, "warn");
});

test("a network error is 'could not verify', not 'down'", () => {
  // No evidence either way: warn rather than invent an outage.
  const verdict = classifyProductionProbe({ networkError: "fetch failed" });
  assert.equal(verdict.level, "warn");
  assert.match(verdict.detail, /fetch failed/);
});

test("a probe with no status is a warning, not a failure", () => {
  assert.equal(classifyProductionProbe({}).level, "warn");
  assert.equal(classifyProductionProbe(undefined).level, "warn");
  assert.equal(classifyProductionProbe(null).level, "warn");
});

test("any other non-serving status is a failure", () => {
  assert.equal(classifyProductionProbe({ status: 500 }).level, "fail");
  assert.equal(classifyProductionProbe({ status: 404 }).level, "fail");
});

test("isDeploymentDisabled matches only the 402 or the Vercel marker", () => {
  assert.equal(isDeploymentDisabled(402, null), true);
  assert.equal(isDeploymentDisabled(200, "DEPLOYMENT_DISABLED"), true);
  assert.equal(isDeploymentDisabled(200, "  deployment_disabled  "), true);
  assert.equal(isDeploymentDisabled(200, null), false);
  assert.equal(isDeploymentDisabled(403, null), false);
  assert.equal(isDeploymentDisabled(null, null), false);
});

test("isDeploymentDisabled recognises DEPLOYMENT_NOT_FOUND (404) but not a bare 404", () => {
  // 2026-11-10: the live origin answered 404 + x-vercel-error on every route.
  assert.equal(isDeploymentDisabled(404, "DEPLOYMENT_NOT_FOUND"), true);
  assert.equal(isDeploymentDisabled(404, "  deployment_not_found  "), true);
  // A healthy origin returns 404 for any path it does not own — without the
  // header this must stay a plain failure, not an account-state verdict.
  assert.equal(isDeploymentDisabled(404, null), false);
  assert.equal(isDeploymentDisabled(404, "NOT_FOUND"), false);
});

test("classifyProductionProbe names the Vercel account state it saw", () => {
  assert.deepEqual(classifyProductionProbe({ status: 404, vercelError: "DEPLOYMENT_NOT_FOUND" }), {
    level: "fail",
    detail: "DOWN: HTTP 404 DEPLOYMENT_NOT_FOUND (Vercel account/deployment is not being served)",
  });
  assert.deepEqual(classifyProductionProbe({ status: 402, vercelError: "DEPLOYMENT_DISABLED" }), {
    level: "fail",
    detail: "DOWN: HTTP 402 DEPLOYMENT_DISABLED (Vercel account/deployment is not being served)",
  });
  // A bare 404 keeps the generic, non-actionable copy.
  assert.deepEqual(classifyProductionProbe({ status: 404 }), {
    level: "fail",
    detail: "origin answered HTTP 404",
  });
});

// The bug this guards: "serving HTTP 200" is not "serving the current build".
// On 2026-11-10 the origin answered 200 while it was four commits behind `main`
// (the new Vercel account has no Git auto-deploy, #547): every GitHub-derived
// check read green and the just-merged work was not live. The watchdog must
// compare the origin's build-info commit to the default branch head.
test("a live build equal to main is current", () => {
  assert.deepEqual(
    classifyDeployFreshness({ liveCommit: "2b899dc6b512", mainCommit: "2b899dc6b512" }),
    { level: "ok", detail: "live build matches main (2b899dc)" },
  );
});

test("a short live SHA that prefixes main still counts as current", () => {
  assert.equal(
    classifyDeployFreshness({ liveCommit: "2b899dc", mainCommit: "2b899dc6b5129368" }).level,
    "ok",
  );
  // and the other direction, so a trimmed main cannot fake a stale deploy
  assert.equal(
    classifyDeployFreshness({ liveCommit: "2b899dc6b5129368", mainCommit: "2b899dc" }).level,
    "ok",
  );
});

test("a live build behind main is a stale deploy, named with both SHAs", () => {
  assert.deepEqual(
    classifyDeployFreshness({ liveCommit: "3644cbe3501b", mainCommit: "2b899dc6b512" }),
    {
      level: "warn",
      detail: "live build 3644cbe is behind main 2b899dc — merged work is not deployed",
    },
  );
});

test("case and surrounding whitespace in the SHAs do not fake a mismatch", () => {
  assert.equal(
    classifyDeployFreshness({ liveCommit: " 2B899DC6B512 ", mainCommit: "2b899dc6b512" }).level,
    "ok",
  );
});

test("a missing commit on either side is unknown, never a failure", () => {
  // No data is not evidence of a stale deploy — inventing a failure from it is
  // the very "green but wrong" bug this family exists to kill.
  assert.deepEqual(classifyDeployFreshness({ mainCommit: "2b899dc" }), {
    level: "unknown",
    detail: "no build-info to compare against main",
  });
  assert.deepEqual(classifyDeployFreshness({ liveCommit: "2b899dc" }), {
    level: "unknown",
    detail: "no build-info to compare against main",
  });
  assert.deepEqual(classifyDeployFreshness({}), {
    level: "unknown",
    detail: "no build-info to compare against main",
  });
  assert.equal(classifyDeployFreshness().level, "unknown");
  assert.equal(classifyDeployFreshness({ liveCommit: 42, mainCommit: "2b899dc" }).level, "unknown");
  assert.equal(classifyDeployFreshness({ liveCommit: "   ", mainCommit: "2b899dc" }).level, "unknown");
});

test("build-info's 'unknown'/'development' placeholders are unknown, not a stale deploy", () => {
  // `src/app/api/build-info/route.ts` falls back to the literal string
  // "unknown" when `VERCEL_GIT_COMMIT_SHA` is unset. That is "could not
  // compare", not a commit behind main — reporting a warn here names a commit
  // that does not exist ("live build unknown is behind main <sha>").
  const main = "2b899dc6b5129368";
  for (const placeholder of ["unknown", "development", "main", "v1.2.3"]) {
    const verdict = classifyDeployFreshness({ liveCommit: placeholder, mainCommit: main });
    assert.equal(verdict.level, "unknown", `${placeholder} must not be a warn`);
    assert.ok(!verdict.detail.includes("is behind main"), verdict.detail);
  }
});

test("a non-commit on the main side is also unknown, never a fabricated comparison", () => {
  assert.equal(classifyDeployFreshness({ liveCommit: "2b899dc6b512", mainCommit: "unknown" }).level, "unknown");
});

test("a real commit compared against a non-commit is unknown, not ok", () => {
  // The guard must not degrade into "anything matches": two different
  // non-commits must not compare as equal.
  assert.notEqual(
    classifyDeployFreshness({ liveCommit: "unknown", mainCommit: "development" }).level,
    "ok",
  );
});

// --- deployFreshnessFinding ------------------------------------------------
//
// The bug this guards: `system-health.mjs` dropped the `deploy` row whenever
// `classifyDeployFreshness` returned `unknown` (`if (freshness.level !==
// 'unknown')`). The check runs unattended on a GitHub runner, and Cloudflare
// answers those IPs with 403, so `fetchLiveCommit()` returns null and the
// verdict is *always* `unknown` in CI. The scheduled report therefore printed
// `OK production serving (HTTP 200)` with no deploy line at all while a commit
// behind `main` was live (#547) — the exact failure the freshness check exists
// to catch, hidden by silence where it runs on a schedule.

test("an unverifiable deploy is a visible warning, never dropped", () => {
  const finding = deployFreshnessFinding({
    level: "unknown",
    detail: "no build-info to compare against main",
  });
  assert.equal(finding.level, "warn");
  assert.equal(finding.area, "deploy");
  assert.match(finding.detail, /could not verify/);
  assert.match(finding.detail, /no build-info to compare against main/);
});

test("a stale deploy stays a warning that names both SHAs", () => {
  const finding = deployFreshnessFinding(
    classifyDeployFreshness({ liveCommit: "3644cbe3501b", mainCommit: "2b899dc6b512" }),
  );
  assert.equal(finding.level, "warn");
  assert.equal(finding.area, "deploy");
  assert.match(finding.detail, /3644cbe/);
  assert.match(finding.detail, /2b899dc/);
});

test("a current deploy reports ok, and a missing verdict reports nothing", () => {
  const ok = deployFreshnessFinding(
    classifyDeployFreshness({ liveCommit: "2b899dc6b512", mainCommit: "2b899dc6b512" }),
  );
  assert.equal(ok.level, "ok");
  assert.equal(deployFreshnessFinding(undefined), null);
  assert.equal(deployFreshnessFinding(null), null);
  assert.equal(deployFreshnessFinding({ level: "bogus", detail: "x" }), null);
});

// The bug this guards: the cron check hardcoded OK ≤45 / WARN ≤75 while its own
// message quoted an "expected" cadence. Two missed runs at the declared cadence
// stayed green for two cycles. Thresholds must scale with the cadence: one
// missed cycle warns, three fail.

test("cron freshness scales with the cadence, not a hardcoded minute count", () => {
  assert.equal(classifyCronFreshness(10).level, "ok");
  assert.equal(classifyCronFreshness(CRON_CADENCE_MINUTES).level, "ok");
  assert.equal(classifyCronFreshness(CRON_CADENCE_MINUTES * 2).level, "warn");
  assert.equal(classifyCronFreshness(CRON_CADENCE_MINUTES * 4).level, "fail");
});

test("two missed cycles at the declared cadence is no longer green", () => {
  const twoCycles = CRON_CADENCE_MINUTES * 2;
  assert.equal(classifyCronFreshness(twoCycles).level, "warn");
});

test("a cadence the caller passes wins over the default", () => {
  assert.equal(classifyCronFreshness(50, 30).level, "warn");
  assert.equal(classifyCronFreshness(20, 30).level, "ok");
});

test("an unreadable gap is reported, never silently ok", () => {
  assert.equal(classifyCronFreshness(Number.NaN), null);
  assert.equal(classifyCronFreshness(-5), null);
  assert.match(classifyCronFreshness(10).detail, /expected ~60/);
});

test("the declared cadence matches the health workflow's cron", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/system-health.yml", import.meta.url),
    "utf8",
  );
  const crons = [...workflow.matchAll(/cron:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(crons.length > 0, "system-health.yml must declare a cron");
  // `13 * * * *` fires once an hour; the interval is the field after the minute.
  const everyHour = crons.some((c) => c.split(/\s+/)[1] === "*");
  assert.ok(everyHour, "expected an hourly cron entry");
  assert.equal(CRON_CADENCE_MINUTES, 60);
});

// #209: the SUPABASE_ACCESS_TOKEN was a bare 36-char UUID (not an `sbp_`
// management token) and the same value sat in RESEND_API_KEY (#186). Every
// production-log read answered `401 {"message":"JWT could not be decoded"}`
// while looking like a service outage, so the diagnosis stayed blind. The
// health check must name the wrong shape instead of staying silent.

test("an sbp_ token is present, whatever the trailing characters", () => {
  assert.equal(classifySupabaseToken("sbp_0123456789abcdef"), "present");
  assert.equal(classifySupabaseToken("  sbp_a-b_c-1234  "), "present");
});

test("a bare UUID — the exact #209 value — is malformed, not missing", () => {
  // 36-char UUID: present but can never authenticate. Calling it "missing"
  // would be a lie, and calling it "present" would hide the 401.
  assert.equal(classifySupabaseToken("d81c0f2e-1a3b-4c5d-8e9f-0123456789ab"), "malformed");
  assert.equal(classifySupabaseToken("sbx_not_a_supabase_token"), "malformed");
});

test("empty and absent values are missing, never malformed", () => {
  assert.equal(classifySupabaseToken(""), "missing");
  assert.equal(classifySupabaseToken("   "), "missing");
  assert.equal(classifySupabaseToken(null), "missing");
  assert.equal(classifySupabaseToken(undefined), "missing");
});

test("a missing token reports nothing — CI never has it, so it is not a misconfig", () => {
  // The scheduled health workflow runs with only GH_TOKEN. Flagging the unset
  // token every hour is exactly the cry-wolf noise this check removes.
  assert.equal(supabaseTokenProblem({ token: undefined }), null);
  assert.equal(supabaseTokenProblem({}), null);
});

test("a malformed token fails with the length and prefix from the #209 report", () => {
  const problem = supabaseTokenProblem({ token: "d81c0f2e-1a3b-4c5d-8e9f-0123456789ab" });
  assert.equal(problem.status, "malformed");
  assert.match(problem.reason, /not an sbp_ token/);
  assert.match(problem.reason, /len=36/);
  assert.match(problem.reason, /prefix=d81c/);
});

test("a token equal to RESEND_API_KEY is a collision, named as one", () => {
  const shared = "sbp_shared_secret_value";
  const problem = supabaseTokenProblem({ token: shared, resendKey: shared });
  assert.equal(problem.status, "collision");
  assert.match(problem.reason, /equals RESEND_API_KEY/);
});

test("a well-formed, distinct token is ok", () => {
  const problem = supabaseTokenProblem({
    token: "sbp_0123456789abcdef",
    resendKey: "re_0123456789abcdef",
  });
  assert.equal(problem.status, "present");
  assert.match(problem.reason, /shape ok/);
});

// #209 one level down: the shape check above says "ok" for a well-formed token,
// but a *revoked or expired* `sbp_` token has the very same shape, so every
// production-log read still answered 401 while the health check stayed green.
// The token must be put to the Management API and its answer must decide.

test("a 200 from the Management API is the only proof the token works", () => {
  const verdict = classifyTokenProbe({ status: 200 });
  assert.equal(verdict.level, "ok");
  assert.match(verdict.reason, /authenticates/);
});

test("a 401 is a failure — the exact #209 symptom the shape check cannot see", () => {
  const verdict = classifyTokenProbe({ status: 401 });
  assert.equal(verdict.level, "fail");
  assert.match(verdict.reason, /HTTP 401/);
  assert.match(verdict.reason, /logs stay unreadable/);
  // 403 is the same story: the token exists but the API will not accept it.
  assert.equal(classifyTokenProbe({ status: 403 }).level, "fail");
});

test("a network error warns, never fails — no evidence the token is wrong", () => {
  const verdict = classifyTokenProbe({ networkError: "fetch failed" });
  assert.equal(verdict.level, "warn");
  assert.match(verdict.reason, /could not verify/);
  assert.match(verdict.reason, /fetch failed/);
});

test("an unexpected status warns and an absent status prints nothing", () => {
  assert.equal(classifyTokenProbe({ status: 500 }).level, "warn");
  assert.match(classifyTokenProbe({ status: 500 }).reason, /HTTP 500/);
  assert.equal(classifyTokenProbe({}), null);
  assert.equal(classifyTokenProbe(), null);
});

// --- resolveDeployEvidence / deployEvidenceFinding --------------------------
//
// #590: the health check measured deploy freshness through one channel only —
// `GET /api/build-info` on the origin — and Cloudflare answers GitHub runners'
// datacenter IPs with 403. So `fetchLiveCommit()` returned null on every
// scheduled run and the deploy verdict was *always* unmeasurable exactly where
// it runs, while the push-triggered `verify-production-deployment.mjs` carried
// the same verdict through the Vercel API. The check must read both channels.

test("the origin channel is preferred when it answers with a commit", () => {
  const evidence = resolveDeployEvidence({
    httpCommit: "2b899dc6b512",
    vercelCommit: "111111111111",
    vercelConfigured: true,
  });
  assert.equal(evidence.liveCommit, "2b899dc6b512");
  assert.equal(evidence.source, "http");
  assert.equal(evidence.unmeasurable, null);
});

test("a 403 on the origin falls back to the Vercel API's commit", () => {
  const evidence = resolveDeployEvidence({
    httpCommit: null,
    httpBlocked: true,
    vercelCommit: "2b899dc6b512",
    vercelConfigured: true,
  });
  assert.equal(evidence.liveCommit, "2b899dc6b512");
  assert.equal(evidence.source, "vercel");
  assert.equal(evidence.blocked, true);
  assert.equal(evidence.unmeasurable, null);
});

test("build-info's non-commit placeholder falls through to the Vercel channel", () => {
  // `build-info` reports the literal "unknown" for a non-Git deploy. That is not
  // a commit to compare, so it must not be trusted as the live build.
  const evidence = resolveDeployEvidence({
    httpCommit: "unknown",
    vercelCommit: "2b899dc6b512",
    vercelConfigured: true,
  });
  assert.equal(evidence.liveCommit, "2b899dc6b512");
  assert.equal(evidence.source, "vercel");
});

test("403 with no Vercel token is unmeasurable and names both missing halves", () => {
  const evidence = resolveDeployEvidence({ httpBlocked: true, vercelConfigured: false });
  assert.equal(evidence.liveCommit, null);
  assert.equal(evidence.source, null);
  assert.match(evidence.unmeasurable, /blocked the probe/);
  assert.match(evidence.unmeasurable, /no VERCEL_TOKEN/);
});

test("a configured token that yields no commit is a different unmeasurable case", () => {
  const evidence = resolveDeployEvidence({ httpBlocked: true, vercelConfigured: true });
  assert.match(evidence.unmeasurable, /Vercel API returned no commit/);
  assert.doesNotMatch(evidence.unmeasurable, /no VERCEL_TOKEN/);
});

test("a measurable deploy is compared to main and reported at its real level", () => {
  // Live behind main → warn, naming both SHAs (the #547 stale-deploy case), even
  // when the commit arrived over the Vercel channel.
  const stale = deployEvidenceFinding({
    httpBlocked: true,
    vercelCommit: "3644cbe3501b",
    vercelConfigured: true,
    mainCommit: "2b899dc6b512",
  });
  assert.equal(stale.level, "warn");
  assert.match(stale.detail, /3644cbe/);
  assert.match(stale.detail, /2b899dc/);

  const current = deployEvidenceFinding({
    httpCommit: "2b899dc6b512",
    mainCommit: "2b899dc6b512",
  });
  assert.equal(current.level, "ok");
});

test("an unmeasurable deploy with no token is an info line, not a warning", () => {
  // The 403 + no-token state is this environment's known blind spot. It must
  // still print (never silently drop, #584) but must not inflate the hourly
  // summary with a permanent warning that buries the real signal (#590).
  const finding = deployEvidenceFinding({ httpBlocked: true, vercelConfigured: false });
  assert.equal(finding.level, "info");
  assert.equal(finding.area, "deploy");
  assert.match(finding.detail, /unmeasurable/);
});

test("any other unmeasurable case stays a warning, never a silent drop", () => {
  // A configured token that still could not answer is unexpected — a real
  // problem, not the known no-token blind spot.
  assert.equal(
    deployEvidenceFinding({ httpBlocked: true, vercelConfigured: true }).level,
    "warn",
  );
  // The origin answered (200) but carried no commit: also unexpected.
  assert.equal(deployEvidenceFinding({ httpCommit: null }).level, "warn");
});

// Both production histories must be read together. A filename absent from
// the legacy exact-filename ledger may still be represented by an alternate
// version or name in Supabase CLI history.

test("migration registry audit recognizes exact versions and renamed CLI names", () => {
  const audit = migrationRegistryAudit({
    files: [
      "20260101000000_alpha.sql",
      "20260102000000_beta.sql",
      "20260103000000_v4_admin_job_moderation_context.sql",
      "20260104000000_untracked.sql",
    ],
    legacyLedgerIds: ["20260101000000_alpha.sql"],
    cliMigrations: [
      { version: "20260101000000", name: "alpha" },
      { version: "20260102000099", name: "beta" },
      { version: "20260103100000", name: "admin_get_job_moderation_context_20260103000000" },
    ],
  });

  assert.deepEqual(audit.cliMatchedFiles, [
    "20260101000000_alpha.sql",
    "20260102000000_beta.sql",
    "20260103000000_v4_admin_job_moderation_context.sql",
  ]);
  assert.deepEqual(audit.legacyMissing, [
    "20260102000000_beta.sql",
    "20260103000000_v4_admin_job_moderation_context.sql",
    "20260104000000_untracked.sql",
  ]);
  assert.deepEqual(audit.legacyMissingButCliMapped, [
    "20260102000000_beta.sql",
    "20260103000000_v4_admin_job_moderation_context.sql",
  ]);
  assert.deepEqual(audit.missingFromBoth, ["20260104000000_untracked.sql"]);
  assert.deepEqual(audit.legacyOnly, []);
  assert.equal(audit.cliHistoryCount, 3);
});

test("migration registry audit identifies histories with no repository file", () => {
  const audit = migrationRegistryAudit({
    files: ["20260101000000_alpha.sql"],
    legacyLedgerIds: ["20260101000000_alpha.sql", "20260102000000_removed.sql"],
    cliMigrations: [
      { version: "20260101000000", name: "alpha" },
      { version: "20260102000000", name: "removed" },
    ],
  });

  assert.deepEqual(audit.legacyOnly, ["20260102000000_removed.sql"]);
  assert.equal(audit.cliOnlyHistory.length, 1);
  assert.equal(audit.cliOnlyHistory[0].version, "20260102000000");
});

test("legacy-ledger gaps mapped by CLI history are not described as unapplied SQL", () => {
  const finding = migrationRegistryFinding({
    files: ["20260101000000_alpha.sql", "20260102000000_beta.sql"],
    legacyLedgerIds: ["20260101000000_alpha.sql"],
    cliMigrations: [
      { version: "20260101000000", name: "alpha" },
      { version: "20260101999999", name: "beta" },
    ],
  });

  assert.equal(finding.level, "warn");
  assert.equal(finding.area, "migrations");
  assert.match(finding.detail, /1 repo filenames absent from the legacy ledger/);
  assert.match(finding.detail, /1 of those are mapped by CLI version\/name/);
  assert.match(finding.detail, /Registry gaps alone do not prove that SQL is unapplied/);
  assert.doesNotMatch(finding.detail, /next deploy treats them as pending/);
});

test("files absent from both registries are named for live SQL-effect review", () => {
  const finding = migrationRegistryFinding({
    files: ["20260101000000_alpha.sql", "20260102000000_untracked.sql"],
    legacyLedgerIds: ["20260101000000_alpha.sql"],
    cliMigrations: [{ version: "20260101000000", name: "alpha" }],
  });

  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /1 files are not represented in either registry/);
  assert.match(finding.detail, /20260102000000_untracked\.sql/);
  assert.match(finding.detail, /verify live SQL effects before classifying or repairing history/);
});

test("an entirely synchronized pair of registries is an ok row", () => {
  const finding = migrationRegistryFinding({
    files: ["20260101000000_alpha.sql"],
    legacyLedgerIds: ["20260101000000_alpha.sql"],
    cliMigrations: [{ version: "20260101000000", name: "alpha" }],
  });
  assert.equal(finding.level, "ok");
  assert.equal(finding.area, "migrations");
  assert.match(finding.detail, /both Production registries cover the repo/);
});

test("no repo file list is caller misuse and stays silent", () => {
  assert.equal(
    migrationRegistryFinding({
      legacyLedgerIds: ["20260101000000_alpha.sql"],
      cliMigrations: [{ version: "20260101000000", name: "alpha" }],
    }),
    null,
  );
});

test("an empty repo file list is a broken read, not an empty repository", () => {
  const finding = migrationRegistryFinding({
    files: [],
    legacyLedgerIds: [],
    cliMigrations: [],
  });
  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /found no migration files/);
});

test("a failed repo read is a warning that says it could not confirm agreement", () => {
  const finding = migrationRegistryFinding({
    files: [],
    repoError: "ENOENT",
    legacyLedgerIds: [],
    cliMigrations: [],
  });
  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /could not list the repo's migrations \(ENOENT\)/);
});

test("a failed legacy ledger read is a warning, not a silent pass", () => {
  const finding = migrationRegistryFinding({
    files: ["a.sql"],
    legacyLedgerError: "401 Unauthorized",
    cliMigrations: [],
  });
  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /could not read the legacy filename ledger \(401 Unauthorized\)/);
});

test("a failed CLI history read is reported without inferring pending SQL", () => {
  const finding = migrationRegistryFinding({
    files: ["a.sql"],
    legacyLedgerIds: [],
    cliHistoryError: "permission denied",
  });
  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /could not read Supabase CLI migration history \(permission denied\)/);
  assert.match(finding.detail, /not proof that SQL is pending/);
});

test("a missing CLI history observation is not a fabricated ok", () => {
  const finding = migrationRegistryFinding({
    files: ["a.sql"],
    legacyLedgerIds: [],
  });
  assert.equal(finding.level, "warn");
  assert.match(finding.detail, /Supabase CLI migration history was not read/);
});

// 7. Duplicate constraints. Production held two check constraints on
// `push_subscriptions` with the identical definition, because a migration was
// rewritten after it first ran: the committed version drops a *differently
// named* constraint before re-adding it, so the auto-named twin from the earlier
// version survived. A rebuilt schema never reproduces it, so only a live read
// can see it — hence this is a system-health check, not just a pgTAP ratchet.
// ---------------------------------------------------------------------------

test("an un-duplicated schema is an ok row that proves the check looked", () => {
  const finding = duplicateConstraintFinding({ rows: [] });
  assert.equal(finding.level, "ok");
  assert.equal(finding.area, "schema");
  assert.match(finding.detail, /no table in public carries two constraints/);
});

test("a duplicated constraint is a warning that names the table", () => {
  const finding = duplicateConstraintFinding({
    rows: [{ table: "push_subscriptions", definition: "CHECK (…)", copies: 2 }],
  });
  assert.equal(finding.level, "warn");
  assert.equal(finding.area, "schema");
  assert.match(finding.detail, /push_subscriptions \(x2\)/);
  assert.match(finding.detail, /renamed a constraint left the auto-named twin/);
});

test("many duplicates are summarised, not dumped", () => {
  const rows = ["a", "b", "c", "d", "e"].map((table) => ({ table, copies: 2 }));
  const finding = duplicateConstraintFinding({ rows });
  assert.match(finding.detail, /a \(x2\), b \(x2\), c \(x2\) and 2 more/);
});

test("no rows array is caller misuse and stays silent", () => {
  assert.equal(duplicateConstraintFinding({}), null);
});

test("a failed live read proves nothing, so it stays silent rather than green", () => {
  assert.equal(duplicateConstraintFinding({ readError: "503" }), null);
});

// ---------------------------------------------------------------------------
// 8. Cron retention. The notification worker is scheduled once a minute and
// pg_cron 1.6.4 — the version the hosted project ships — has no retention
// setting, so `cron.job_run_details` grows without bound unless some scheduled
// job prunes it. The worker's own command posts an HTTP request and never names
// the table, so retention is a *sibling* job that reclaims the history for
// everyone; the invariant is "the log is bounded", not "every job prunes it".
// The schedule lives only in Production, so the pgTAP suite cannot assert it;
// only a live read of `cron.job` can, which is what this check does.
// ---------------------------------------------------------------------------

const PRUNING_JOB = {
  jobid: 2,
  jobname: "cron-run-details-retention",
  command: "delete from cron.job_run_details where start_time < now() - interval '3 days'",
};
const WORKER_JOB = {
  jobid: 1,
  jobname: "send-application-notifications",
  command: "select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets))",
};

test("a job that prunes its run history is ok", () => {
  const finding = cronRetentionFinding({ jobs: [PRUNING_JOB] });
  assert.equal(finding.level, "ok");
  assert.equal(finding.area, "cron");
  assert.match(finding.detail, /cron\.job_run_details is pruned by cron-run-details-retention/);
});

test("the worker alone never prunes, so it is a warning that names it", () => {
  const finding = cronRetentionFinding({ jobs: [WORKER_JOB] });
  assert.equal(finding.level, "warn");
  assert.equal(finding.area, "cron");
  assert.match(finding.detail, /no scheduled job prunes cron\.job_run_details/);
  assert.match(finding.detail, /send-application-notifications/);
  assert.match(finding.detail, /grows without bound/);
});

test("the warning reports the log size so the operator has something to act on", () => {
  const finding = cronRetentionFinding({
    jobs: [WORKER_JOB],
    runDetails: { rows: 22953, sizeBytes: 27 * 1024 * 1024 },
  });
  assert.match(finding.detail, /holds 22953 row\(s\) \(27 MB\)/);
});

test("a size the read could not give is simply omitted", () => {
  const finding = cronRetentionFinding({ jobs: [WORKER_JOB], runDetails: { rows: 12 } });
  assert.match(finding.detail, /holds 12 row\(s\)/);
  assert.doesNotMatch(finding.detail, /holds 12 row\(s\) \(/);
});

test("a sibling retention job keeps the worker's history bounded", () => {
  const finding = cronRetentionFinding({ jobs: [WORKER_JOB, PRUNING_JOB] });
  assert.equal(finding.level, "ok");
  assert.match(finding.detail, /2 scheduled job\(s\)/);
  assert.match(finding.detail, /is pruned by cron-run-details-retention/);
});

test("no scheduled jobs at all is ok", () => {
  const finding = cronRetentionFinding({ jobs: [] });
  assert.equal(finding.level, "ok");
  assert.match(finding.detail, /no pg_cron job is scheduled/);
});

test("no jobs array is caller misuse and stays silent", () => {
  assert.equal(cronRetentionFinding({}), null);
});

test("a failed live read proves nothing, so it stays silent rather than green", () => {
  assert.equal(cronRetentionFinding({ readError: "503" }), null);
});


test("redRunsOnMain ignores historical failures from removed workflows but keeps active failures", () => {
  const redRuns = redRunsOnMain([
    {
      name: "Send engagement digest",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-12-07T20:28:33Z",
      workflowDatabaseId: 416490604,
      databaseId: 47911813815,
    },
    {
      name: "Verify production deployment",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-12-15T11:26:06Z",
      workflowDatabaseId: 402253628,
      databaseId: 49529157331,
    },
    {
      name: "System health",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-12-15T12:39:34Z",
      workflowDatabaseId: 408577558,
      databaseId: 49542014036,
    },
  ], [402253628, 408577558]);

  assert.deepEqual(redRuns.map((run) => run.name), ["Verify production deployment"]);
  assert.equal(redRuns[0].databaseId, 49529157331);
});

test("redRunsOnMain keeps active workflows with the same display name independent", () => {
  const redRuns = redRunsOnMain([
    {
      name: "Deployment",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-12-15T10:00:00Z",
      workflowDatabaseId: 100,
      databaseId: 1000,
    },
    {
      name: "Deployment",
      status: "completed",
      conclusion: "success",
      createdAt: "2026-12-15T11:00:00Z",
      workflowDatabaseId: 200,
      databaseId: 2000,
    },
  ], [100, 200]);

  assert.equal(redRuns.length, 1);
  assert.equal(redRuns[0].workflowDatabaseId, 100);
  assert.equal(redRuns[0].databaseId, 1000);
});

test("redRunsOnMain keeps historical reds visible when the active workflow inventory is unavailable", () => {
  const redRuns = redRunsOnMain([
    {
      name: "Send engagement digest",
      status: "completed",
      conclusion: "failure",
      createdAt: "2026-12-07T20:28:33Z",
      workflowDatabaseId: 416490604,
    },
  ], null);

  assert.deepEqual(redRuns.map((run) => run.name), ["Send engagement digest"]);
});
