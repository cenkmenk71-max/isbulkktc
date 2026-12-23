/**
 * Pure decision helpers for the system-health check.
 *
 * `system-health.mjs` talks to GitHub at import time, so it cannot be imported
 * by a unit test. The decision worth pinning — which workflow on the default
 * branch is red — lives here, testable without touching the network.
 */

/**
 * This check's own workflow name, as declared in `.github/workflows/system-health.yml`.
 *
 * Kept here, and asserted against the workflow file by a unit test, so the two
 * cannot drift: renaming the workflow without updating this would silently
 * un-exclude it and re-break the gate.
 */
export const HEALTH_WORKFLOW = 'System health';

/**
 * CI job names that only aggregate other jobs, so they carry no gate of their own.
 *
 * `Quality, database and E2E` in `.github/workflows/ci.yml` declares
 * `needs: [static, database, e2e]` and does nothing but fail when any of them
 * failed; branch protection still requires it so the required-check name never
 * moves. Because it mirrors its dependencies, it is red on every PR exactly when
 * `static` is red, which makes `queueGlobalGates` read one shared cause as two
 * independent gates ("Static checks" *and* "Quality, database and E2E"). Naming
 * the aggregator as a second cause inflates one freeze into two and hides that
 * the aggregator has no failure to fix — the cause is always its dependency.
 *
 * Kept here, and asserted against the workflow file by a unit test, so renaming
 * the aggregator job cannot silently re-introduce the double count.
 */
export const CI_AGGREGATOR_CHECKS = new Set(['Quality, database and E2E']);

/**
 * The scheduled cadence of the workflow this check watches, in minutes.
 *
 * `.github/workflows/system-health.yml` runs hourly (`13 * * * *`). The health
 * check measures the gap since the newest run; tying its thresholds to this
 * number (asserted against the workflow by a unit test) means a dropped run
 * shows up a cycle earlier and the two cannot drift.
 */
export const CRON_CADENCE_MINUTES = 60;

/**
 * The newest completed run of each workflow that ran on the default branch.
 *
 * The gate on `main` is not one fixed workflow. `isbulkktc CI` ran on push until
 * #375 dropped that trigger, while `Verify production deployment` kept running
 * and went red; a health check that names a single workflow goes blind the
 * moment the gate moves. Grouping whatever GitHub returns cannot go stale that
 * way — a workflow added tomorrow is covered without a code change.
 *
 * @param {Array<{name?: string, conclusion?: string|null, status?: string, createdAt?: string}>} runs
 * @returns {Map<string, {name: string, conclusion: string|null, createdAt: string}>}
 */
export function newestRunPerWorkflow(runs) {
  const newest = new Map();
  for (const run of runs ?? []) {
    if (!run?.name || run.status !== 'completed') continue;
    const seen = newest.get(run.name);
    if (!seen || String(run.createdAt) > String(seen.createdAt)) {
      newest.set(run.name, run);
    }
  }
  return newest;
}

/**
 * Workflows whose newest completed run on the branch failed.
 *
 * Only `failure` counts: a cancelled run is a superseded push, not a broken
 * gate, and treating it as one would cry wolf on every back-to-back merge.
 *
 * @param {Array<{name?: string, conclusion?: string|null, status?: string, createdAt?: string}>} runs
 * @returns {string[]}
 */
export function failingWorkflows(runs) {
  return [...newestRunPerWorkflow(runs).entries()]
    .filter(([, run]) => run.conclusion === 'failure')
    .map(([name]) => name);
}

/**
 * The newest completed run for every currently active workflow ID.
 *
 * Historical runs remain available after a workflow is deleted or disabled.
 * Filter by current IDs before selecting the newest run, and group by ID rather
 * than display name so a deleted or same-name workflow cannot hide an active
 * workflow's red result.
 *
 * @param {Array<{name?: string, conclusion?: string|null, status?: string, createdAt?: string, workflowDatabaseId?: string|number}>} runs
 * @param {Set<string>} activeIds
 * @returns {Map<string, object>}
 */
function newestRunPerActiveWorkflowId(runs, activeIds) {
  const newest = new Map();
  for (const run of runs ?? []) {
    if (!run?.name || run.status !== 'completed') continue;
    const workflowId = String(run.workflowDatabaseId ?? '');
    if (!activeIds.has(workflowId)) continue;
    const seen = newest.get(workflowId);
    if (!seen || String(run.createdAt) > String(seen.createdAt)) {
      newest.set(workflowId, run);
    }
  }
  return newest;
}

/**
 * The newest failed run of each workflow on the branch, excluding the health
 * check's own workflow, as the run objects themselves (so the caller can read
 * fields such as `databaseId`).
 *
 * If the current workflow inventory is known, deleted/disabled workflow history
 * is excluded. If it is unknown, keep the conservative history view rather than
 * declaring main green without complete evidence.
 *
 * @param {Array<{name?: string, conclusion?: string|null, status?: string, createdAt?: string, workflowDatabaseId?: string|number}>} runs
 * @param {Array<string|number>|null} activeWorkflowIds
 * @returns {Array<{name: string, conclusion: string|null, createdAt: string}>}
 */
export function redRunsOnMain(runs, activeWorkflowIds = null) {
  const newest = Array.isArray(activeWorkflowIds)
    ? newestRunPerActiveWorkflowId(runs, new Set(activeWorkflowIds.map(String)))
    : newestRunPerWorkflow(runs);

  return [...newest.values()].filter(
    (run) => run.conclusion === 'failure' && run.name !== HEALTH_WORKFLOW,
  );
}

/**
 * Workflows whose newest completed run on the branch failed, excluding the
 * health check's own workflow.
 *
 * @param {Array<{name?: string, conclusion?: string|null, status?: string, createdAt?: string, workflowDatabaseId?: string|number}>} runs
 * @param {Array<string|number>|null} activeWorkflowIds
 * @returns {string[]}
 */
export function redWorkflowsOnMain(runs, activeWorkflowIds = null) {
  return redRunsOnMain(runs, activeWorkflowIds).map((run) => run.name);
}

/**
 * Split the red workflows on `main` into real failures and transient startup
 * glitches.
 *
 * GitHub's scheduler occasionally reports a run as `failure` without ever
 * starting a job — the runner never picked the run up, so it has zero jobs and
 * no logs. Counting that as "main CI red" makes the gate fail on a GitHub
 * hiccup, and worse, the false red buries a real one in the same report. A red
 * run that actually ran a job (job count > 0) is a real failure; a red run with
 * zero jobs is a glitch, worth a warning, not a failure.
 *
 * When the job count is unknown (`null` — the lookup failed) the run is treated
 * as real. A check must never turn a red into a green just because it could not
 * look; fail-safe here means the gate stays loud until it has proof of a glitch.
 *
 * @param {Array<{name: string, jobCount?: number|null}>} redRuns
 * @returns {{real: string[], glitches: string[]}}
 */
export function classifyRedRuns(redRuns) {
  const real = [];
  const glitches = [];
  for (const run of redRuns ?? []) {
    const jobs = run?.jobCount;
    if (Number.isFinite(jobs) && jobs === 0) glitches.push(run.name);
    else real.push(run.name);
  }
  return { real, glitches };
}

/**
 * Supabase management-API access tokens are prefixed `sbp_`.
 *
 * A value that is present but not in that shape — a bare UUID, a Resend key, a
 * truncated paste — can never authenticate: the Management API answers
 * `401 {"message":"JWT could not be decoded"}`. That is how the token went
 * unnoticed while every production-log read failed (#209), and the same value
 * had been copied into the `RESEND_API_KEY` slot (#186), so the two secrets
 * were mixed. Distinguishing "missing" from "malformed" lets the health check
 * name the problem instead of a bare 401 that looks like a service outage.
 *
 * Deliberately loose on length: the shape check exists to catch a *wrong* value
 * (a foreign token), not to re-implement Supabase's token format.
 */
const supabaseTokenPattern = /^sbp_[A-Za-z0-9_-]{4,}$/;

/**
 * @param {string|null|undefined} value
 * @returns {'missing'|'malformed'|'present'}
 */
export function classifySupabaseToken(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "missing";
  return supabaseTokenPattern.test(trimmed) ? "present" : "malformed";
}

/**
 * Why a Supabase token is unusable, or `null` when there is nothing to report.
 *
 * Returns `null` for a `missing` token: an unset value in a context that never
 * had it (CI runs the health check with only `GH_TOKEN`) is "not configured
 * here", not a misconfiguration, and flagging it every scheduled run would be
 * the same cry-wolf noise this check keeps removing. A present-but-wrong token
 * is the real failure and is named with its length and prefix — the two fields
 * the #209 report used — so the operator sees *why* the 401 happened.
 *
 * @param {{token?: string|null, resendKey?: string|null}} secrets
 * @returns {{status: string, reason: string}|null}
 */
export function supabaseTokenProblem({ token, resendKey } = {}) {
  const status = classifySupabaseToken(token);
  if (status === "missing") return null;
  const trimmed = token.trim();
  if (status === "malformed") {
    return {
      status,
      reason: `SUPABASE_ACCESS_TOKEN is not an sbp_ token (len=${trimmed.length}, prefix=${trimmed.slice(0, 4)}) — Management API returns 401 and production logs stay unreadable.`,
    };
  }
  if (resendKey && trimmed === resendKey.trim()) {
    return {
      status: "collision",
      reason:
        "SUPABASE_ACCESS_TOKEN equals RESEND_API_KEY — two secrets mixed (#186/#209).",
    };
  }
  return { status, reason: "SUPABASE_ACCESS_TOKEN shape ok" };
}

/**
 * Verdict on whether a correctly-shaped token actually authenticates.
 *
 * The shape check above catches a value that can never work (a bare UUID). It
 * cannot catch a token that *looks* right but the API rejects: a revoked or
 * expired `sbp_` token has the same shape as a live one, so the health check
 * says `shape ok` while every production-log read still answers `401
 * {"message":"JWT could not be decoded"}`. That is #209 one level down — the
 * same "the indicator trusts the form, not the answer" family — so the token is
 * put to the Management API and its answer is what decides.
 *
 * `networkError` is a warning, never a failure: the probe has no evidence the
 * token is wrong, only that it could not ask. A missing verdict (`null`) means
 * the caller should print nothing.
 *
 * @param {{status?: number|null, networkError?: string}} probe
 * @returns {{level: 'ok'|'warn'|'fail', reason: string}|null}
 */
export function classifyTokenProbe({ status, networkError } = {}) {
  if (networkError) {
    return { level: "warn", reason: `could not verify the token (${networkError})` };
  }
  if (status === 200) {
    return { level: "ok", reason: "token authenticates against the Management API" };
  }
  if (status === 401 || status === 403) {
    return {
      level: "fail",
      reason: `Management API rejected the token (HTTP ${status}) — production logs stay unreadable`,
    };
  }
  if (!Number.isFinite(status)) return null;
  return {
    level: "warn",
    reason: `Management API answered HTTP ${status} — could not confirm the token`,
  };
}

/**
 * Whether GitHub has left a pull request's merge state uncomputed.
 *
 * `mergeStateStatus` is computed lazily: the first read after a push returns
 * `UNKNOWN` ("the merge state could not be computed"), and the very same PR
 * reads `CLEAN` a moment later. `UNKNOWN` (or a missing value) is therefore
 * "cannot judge", not "not moving".
 *
 * @param {string|null|undefined} status
 * @returns {boolean}
 */
export function isUnresolvedMergeState(status) {
  return status == null || status === 'UNKNOWN';
}

/**
 * Open pull requests that are old and genuinely not moving.
 *
 * The point of this warning is to surface a PR nobody is advancing. A PR whose
 * merge state GitHub has not computed yet is not evidence of that: treating
 * `UNKNOWN` as "not CLEAN" made the check cry wolf about a mergeable PR (#493
 * sat `CLEAN` while the check called it stuck), and a false warning buries the
 * real one behind it — the same "the indicator reads its own error" family as
 * the zero-job run glitch. A PR is stuck only when its state is *known* and
 * not `CLEAN`; `UNKNOWN`/missing is skipped so the next pass (by which time
 * GitHub has resolved it) decides.
 *
 * @param {Array<{number: number, mergeStateStatus?: string|null, createdAt?: string}>} prs
 * @param {{now?: number, maxAgeHours?: number}} [options]
 * @returns {Array<object>}
 */
export function stuckPullRequests(prs, { now = Date.now(), maxAgeHours = 3 } = {}) {
  return (prs ?? []).filter((pr) => {
    if (!pr || isUnresolvedMergeState(pr.mergeStateStatus)) return false;
    const ageHours = (now - new Date(pr.createdAt).getTime()) / 3600000;
    return pr.mergeStateStatus !== 'CLEAN' && ageHours > maxAgeHours;
  });
}

/**
 * A check conclusion that means "this gate is red".
 *
 * `CANCELLED` is deliberately absent: a back-to-back push cancels the older run
 * on purpose, so a cancelled check is a superseded push, not a broken gate —
 * the same distinction `failingWorkflows` draws for workflow runs.
 */
const RED_CONCLUSIONS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT']);
const RED_STATES = new Set(['FAILURE', 'ERROR']);

/**
 * Whether a single check in a PR's rollup is red.
 *
 * The rollup mixes two shapes: Actions check runs carry `conclusion`/`status`,
 * commit status contexts carry `state`. Read whichever is present.
 *
 * @param {{conclusion?: string|null, state?: string|null}} check
 * @returns {boolean}
 */
export function isRedCheck(check) {
  if (!check) return false;
  const conclusion = (check.conclusion ?? '').toUpperCase();
  if (RED_CONCLUSIONS.has(conclusion)) return true;
  return RED_STATES.has((check.state ?? '').toUpperCase());
}

/**
 * Open pull requests that are blocked by a *red* check.
 *
 * `stuckPullRequests` only sees the merge state: a PR is "not moving" when its
 * state is known and not `CLEAN`. That is blind to *why*. A queue-global gate
 * (one that scans the whole queue, e.g. a branch-protection check that reads
 * every open PR) can go red on one PR and leave every other open PR reading
 * `BLOCKED` too; the health check then reports "PRs: N open, all moving" while
 * nothing can merge — the watchdog reads "not aged out" as "advancing". A merge
 * state of `BLOCKED` with a red check is the specific, actionable state the
 * operator must name: nobody advances it because a gate refuses it, and it stays
 * red until the underlying cause is fixed.
 *
 * Unlike `stuckPullRequests` this is *not* age-gated. The `UNKNOWN` merge state
 * already covers the window right after a push (GitHub computes the merge state
 * lazily), and a `FAILURE` in the rollup is for the current head SHA — a durable
 * verdict on this commit, not the merge-state churn the age gate exists to
 * smooth over. Age-gating here would leave a multi-hour blind window in which
 * the watchdog keeps claiming the queue is moving while it is frozen.
 *
 * @param {Array<{number: number, mergeStateStatus?: string|null, statusCheckRollup?: Array<object>|null}>} prs
 * @returns {Array<{number: number, redChecks: string[]}>}
 */
export function redPullRequests(prs) {
  const red = [];
  for (const pr of prs ?? []) {
    if (!pr || isUnresolvedMergeState(pr.mergeStateStatus)) continue;
    if (pr.mergeStateStatus === 'CLEAN') continue;
    const redChecks = (pr.statusCheckRollup ?? [])
      .filter(isRedCheck)
      .map((check) => check.name ?? check.context ?? '(unnamed check)');
    if (redChecks.length > 0) red.push({ number: pr.number, redChecks });
  }
  return red;
}

/**
 * Red checks that refuse more than one open pull request at once.
 *
 * Some gates read *every* open PR instead of just the one they run on: a
 * whole-queue gate fails when any PR edits a file it does not own, so a single
 * mistake marks that check red on *every* PR in the queue. That is
 * a self-inflicted freeze — the queue cannot drain no matter how healthy each
 * individual PR is — and it is a different diagnosis from a PR failing its own
 * tests. `redPullRequests` names the gate per PR but cannot say it is shared, so
 * the operator sees two unrelated reds instead of one systemic cause.
 *
 * A check is queue-global when the same check name is red on two or more open
 * PRs. One PR alone cannot distinguish "my gate is broken" from "a shared gate
 * is broken", so a single red is deliberately not reported here.
 *
 * Aggregator checks (`CI_AGGREGATOR_CHECKS`) are excluded: they only mirror their
 * dependencies, so counting them would report one shared cause as two gates and
 * point the operator at a job that has nothing of its own to fix.
 *
 * @param {Array<object>} prs same shape as {@link redPullRequests}
 * @returns {Array<{check: string, prs: number[]}>}
 */
export function queueGlobalGates(prs) {
  const byCheck = new Map();
  for (const pr of redPullRequests(prs)) {
    for (const check of pr.redChecks) {
      if (CI_AGGREGATOR_CHECKS.has(check)) continue;
      if (!byCheck.has(check)) byCheck.set(check, new Set());
      byCheck.get(check).add(pr.number);
    }
  }
  const gates = [];
  for (const [check, prNumbers] of byCheck) {
    const numbers = [...prNumbers];
    if (numbers.length > 1) gates.push({ check, prs: numbers });
  }
  return gates;
}

/**
 * Vercel's marker for a deployment the account is no longer allowed to serve.
 *
 * `402 Payment Required` with `x-vercel-error: DEPLOYMENT_DISABLED` means the
 * account is blocked, suspended or over quota. It is an account state, not an
 * application bug: the origin is down for every visitor and redeploying does not
 * fix it. On 2026-11-10 the live origin switched to **404** with
 * `x-vercel-error: DEPLOYMENT_NOT_FOUND` — same account-level state, different
 * marker. A bare 404 must NOT match: a healthy origin answers 404 for every path
 * it does not own, so only the `x-vercel-error` header disambiguates it (the 402
 * is unambiguous on its own). Kept as a pure predicate (mirroring
 * `verify-production-deployment.mjs`) so the probe's verdict is testable without
 * the network.
 *
 * @param {number|null|undefined} status
 * @param {string|null|undefined} vercelError
 * @returns {boolean}
 */
export function isDeploymentDisabled(status, vercelError) {
  if (status === 402) return true;
  return vercelAccountState(vercelError) !== '';
}

/** The account-state marker Vercel sent, normalised, or "" when there is none. */
function vercelAccountState(vercelError) {
  if (typeof vercelError !== 'string') return '';
  const marker = vercelError.trim().toUpperCase();
  return marker === 'DEPLOYMENT_DISABLED' || marker === 'DEPLOYMENT_NOT_FOUND' ? marker : '';
}

/**
 * Classify a reachability probe of the production origin.
 *
 * The operator's other checks read GitHub's view of the world: a red workflow, a
 * stalled PR. None of them can see that the site itself is gone. On 2026-11-10
 * `push-dispatch` had been failing every ten minutes for two hours while the
 * health check only named the symptom workflow — and the origin answered
 * `402 DEPLOYMENT_DISABLED` to everyone. A red workflow is a symptom; "the site
 * is down" is the finding, and it must be read directly from the origin.
 *
 * A 402 / `DEPLOYMENT_DISABLED` / `DEPLOYMENT_NOT_FOUND` is a hard failure: the
 * site is down for real visitors, which outranks a workflow that merely reports
 * it. A 403/429 is the edge blocking the probe (Cloudflare answers datacenter IPs
 * that way) — that is "could not verify", a warning, never a failure. A network
 * error is likewise "could not verify" rather than "down": the probe has no
 * evidence either way, so it warns instead of inventing an outage.
 *
 * @param {{status?: number|null, vercelError?: string|null, networkError?: string|null}} probe
 * @returns {{level: 'ok'|'warn'|'fail', detail: string}}
 */
export function classifyProductionProbe(probe) {
  const { status, vercelError, networkError } = probe ?? {};
  if (networkError) {
    return { level: 'warn', detail: `could not reach the origin (${networkError})` };
  }
  if (typeof status !== 'number') {
    return { level: 'warn', detail: 'probe returned no status' };
  }
  if (isDeploymentDisabled(status, vercelError)) {
    const state = vercelAccountState(vercelError);
    return {
      level: 'fail',
      detail: state
        ? `DOWN: HTTP ${status} ${state} (Vercel account/deployment is not being served)`
        : `DOWN: HTTP ${status} (Vercel account blocked or over quota)`,
    };
  }
  if (status >= 200 && status < 400) {
    return { level: 'ok', detail: `serving (HTTP ${status})` };
  }
  if (status === 403 || status === 429) {
    return { level: 'warn', detail: `HTTP ${status} (edge blocked the probe — could not verify)` };
  }
  return { level: 'fail', detail: `origin answered HTTP ${status}` };
}

/** A hex commit SHA (7–40 chars); anything else is not a commit and cannot be compared. */
const COMMIT_SHA = /^[0-9a-f]{7,40}$/;

/**
 * Compare the commit the live origin serves to the default branch head.
 *
 * "Serving HTTP 200" is not "serving the current build". On 2026-11-10 the
 * origin answered 200 while it was four commits behind `main` (the new Vercel
 * account has no Git auto-deploy, #547): every check that reads GitHub's view
 * said green while the work the team just merged was not live. The origin's
 * `/api/build-info` reports the commit it was built from; compare it here.
 *
 * A short SHA on either side counts as current when it prefixes the other, so a
 * trimmed `build-info` still matches. Missing or non-string input is `unknown`,
 * never a failure — the probe has no evidence of a stale deploy, only that it
 * could not compare, and inventing a failure from no data is the very bug this
 * family is about.
 *
 * `build-info` reports the literal `"unknown"` (and `"development"`) when
 * `VERCEL_GIT_COMMIT_SHA` is unset, which is a non-Git deploy, not a stale one.
 * A value that is not a commit at all is "could not compare", so it must return
 * `unknown` too — otherwise the check prints "live build unknown is behind main
 * <sha> — merged work is not deployed", a fabricated warning naming a commit
 * that does not exist. Requiring a hex SHA is the same guard
 * `verify-production-deployment.mjs`'s `normalizeCommit` uses.
 *
 * @param {{liveCommit?: string|null, mainCommit?: string|null}} [input]
 * @returns {{level: 'ok'|'warn'|'unknown', detail: string}}
 */
export function classifyDeployFreshness({ liveCommit, mainCommit } = {}) {
  const live = typeof liveCommit === 'string' ? liveCommit.trim().toLowerCase() : '';
  const main = typeof mainCommit === 'string' ? mainCommit.trim().toLowerCase() : '';
  if (!live || !main) {
    return { level: 'unknown', detail: 'no build-info to compare against main' };
  }
  if (!COMMIT_SHA.test(live) || !COMMIT_SHA.test(main)) {
    const reported = COMMIT_SHA.test(live) ? main : live;
    return {
      level: 'unknown',
      detail: `build-info reported "${reported.slice(0, 16)}" instead of a commit — cannot compare`,
    };
  }
  if (live === main || live.startsWith(main) || main.startsWith(live)) {
    return { level: 'ok', detail: `live build matches main (${live.slice(0, 7)})` };
  }
  return {
    level: 'warn',
    detail: `live build ${live.slice(0, 7)} is behind main ${main.slice(0, 7)} — merged work is not deployed`,
  };
}

/**
 * Turn a deploy-freshness verdict into a finding, or `null` when there is
 * nothing to report.
 *
 * `classifyDeployFreshness` has three levels, but `unknown` is not one of the
 * report's icons (OK/WARN/FAIL). The caller must still surface it: the health
 * check runs unattended on a GitHub runner, and Cloudflare answers those IPs
 * with 403, so `fetchLiveCommit()` fails and every comparison returns `unknown`.
 * Dropping that row made the report **silent about the deploy** exactly where it
 * runs on a schedule — `OK production serving (HTTP 200)` sat alone while a
 * commit behind `main` was live, which is #547 (the stale deploy) the freshness
 * check exists to catch. Silence is read as health.
 *
 * So `unknown` maps to a **warning** that names the missing evidence. It is
 * deliberately not a failure: no data is not evidence of a stale deploy, and the
 * local probe (which can reach the origin) still reports a real mismatch as
 * `warn`. A warning cannot silently pass — it prints and bumps the exit summary —
 * which is the point.
 *
 * @param {{level: 'ok'|'warn'|'unknown', detail: string}} [freshness]
 * @returns {{level: 'ok'|'warn', area: 'deploy', detail: string}|null}
 */
export function deployFreshnessFinding(freshness) {
  if (!freshness || typeof freshness.detail !== 'string') return null;
  if (freshness.level === 'unknown') {
    return { level: 'warn', area: 'deploy', detail: `could not verify (${freshness.detail})` };
  }
  if (freshness.level === 'ok' || freshness.level === 'warn') {
    return { level: freshness.level, area: 'deploy', detail: freshness.detail };
  }
  return null;
}

/** A value that is a real hex commit, trimmed, or `null` for anything else. */
function commitOrNull(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return COMMIT_SHA.test(trimmed) ? trimmed : null;
}

/**
 * Pick the live commit to trust from the two channels, or say why neither can
 * answer.
 *
 * The health check has two ways to learn what production is serving: the origin's
 * `/api/build-info` (works from a laptop, blocked from a GitHub runner by
 * Cloudflare's 403) and the Vercel API's production alias (works from CI, needs
 * `VERCEL_TOKEN`). `verify-production-deployment.mjs` treats them as two channels
 * for the same question; the health check must too, or the scheduled run is
 * blind exactly where it runs (#590). Prefer the origin (it proves the site is
 * actually reachable) and fall back to the API.
 *
 * A non-commit value (`build-info`'s literal `"unknown"`, a placeholder) is not a
 * live commit: it cannot be compared, so it falls through to the other channel
 * rather than being trusted and reported as a stale deploy.
 *
 * `unmeasurable` is a human phrase naming what was missing, kept for the caller
 * to print — this check must never drop the deploy row (silence reads as health,
 * #547/#584), but a 403 with no token is an environment limitation, not a defect,
 * and must not inflate every scheduled run with a warning (#590).
 *
 * @param {{httpCommit?: string|null, httpBlocked?: boolean, vercelCommit?: string|null, vercelConfigured?: boolean}} [channels]
 * @returns {{liveCommit: string|null, source: 'http'|'vercel'|null, blocked: boolean, unmeasurable: string|null}}
 */
export function resolveDeployEvidence({
  httpCommit,
  httpBlocked = false,
  vercelCommit,
  vercelConfigured = false,
} = {}) {
  const http = commitOrNull(httpCommit);
  if (http) return { liveCommit: http, source: 'http', blocked: httpBlocked, unmeasurable: null };
  const vercel = commitOrNull(vercelCommit);
  if (vercel) return { liveCommit: vercel, source: 'vercel', blocked: httpBlocked, unmeasurable: null };

  const reason = httpBlocked
    ? 'the origin blocked the probe (HTTP 403)'
    : 'the origin reported no build-info';
  const fallback = vercelConfigured
    ? 'the Vercel API returned no commit'
    : 'no VERCEL_TOKEN is configured';
  return {
    liveCommit: null,
    source: null,
    blocked: httpBlocked,
    unmeasurable: `${reason} and ${fallback}`,
  };
}

/**
 * The deploy finding, decided from both channels.
 *
 * Wraps {@link resolveDeployEvidence} and {@link deployFreshnessFinding}: when a
 * channel yields a commit the verdict is the normal freshness comparison; when
 * neither can, the row is still printed but its level depends on *why*. A 403
 * with no token is this environment's known blind spot — an `info` line that
 * prints and is excluded from the warning tally, so the operator keeps seeing it
 * without the summary crying wolf every hour (#590). Every other unmeasurable
 * case is unexpected and stays a `warn` (#584's rule: never silently drop).
 *
 * @param {{httpCommit?: string|null, httpBlocked?: boolean, vercelCommit?: string|null, vercelConfigured?: boolean, mainCommit?: string|null}} [input]
 * @returns {{level: 'ok'|'warn'|'info', area: 'deploy', detail: string}|null}
 */
export function deployEvidenceFinding(input = {}) {
  const evidence = resolveDeployEvidence(input);
  if (evidence.liveCommit) {
    return deployFreshnessFinding(
      classifyDeployFreshness({ liveCommit: evidence.liveCommit, mainCommit: input.mainCommit }),
    );
  }
  const expected = evidence.blocked && !input.vercelConfigured;
  return {
    level: expected ? 'info' : 'warn',
    area: 'deploy',
    detail: `unmeasurable — ${evidence.unmeasurable}`,
  };
}

/**
 * Classify the gap since the newest scheduled run of the health workflow.
 *
 * The check used to hardcode OK ≤45 min / WARN ≤75 min while quoting an
 * "expected ~N" cadence. That let a pass that simply did not fire stay green for
 * two whole cycles. The thresholds are multiples of the declared cadence — a
 * single missed cycle warns, three missed cycles fail — so one dropped run is
 * visible a cycle earlier.
 *
 * @param {number} minutes minutes since the newest run
 * @param {number} [cadence] the schedule in minutes (defaults to the workflow's)
 * @returns {{level: 'ok'|'warn'|'fail', detail: string}|null}
 */
export function classifyCronFreshness(minutes, cadence = CRON_CADENCE_MINUTES) {
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  const detail = `last run ${minutes.toFixed(0)} min ago (expected ~${cadence})`;
  if (minutes > cadence * 3) return { level: 'fail', detail };
  if (minutes > cadence * 1.5) return { level: 'warn', detail };
  return { level: 'ok', detail };
}

/**
 * Compare the migration files in the repository to the rows recorded in the
 * production ledger.
 *
 * The hosted project does not use the Supabase CLI's migration history; the
 * deploy tooling records every applied migration by exact filename in
 * `public._applied_migrations` (see `docs/runbooks/production-launch.md` §2).
 * The runbook's own step 6 requires the two sets to match — `diff` between the
 * directory and the ledger must be empty — but nothing enforced it, so a
 * deployer that skipped step 5 left a migration applied with no ledger row.
 * That is harmless only while the file is idempotent: the next deploy computes
 * the pending set from the ledger, so an *unrecorded* non-idempotent migration
 * (an unguarded `create trigger`/`create policy`/`add constraint`) is re-run and
 * aborts the deploy partway, leaving the schema half-applied.
 *
 * `repoOnly` is the drift that matters — files present in the repo but missing
 * from the ledger, i.e. migrations the next deploy will treat as pending. The
 * reverse (`ledgerOnly`) is unusual but reported too, since it means the ledger
 * names a file the repository no longer has. Both are sorted so the message is
 * deterministic; duplicates and non-string entries are ignored.
 *
 * @param {{files?: string[], ledgerIds?: string[]}} [input]
 * @returns {{repoOnly: string[], ledgerOnly: string[], checked: number}}
 */
/**
 * The production project has two migration registries with different identity
 * schemes: an exact filename ledger and Supabase CLI version/name history.
 * A missing exact filename can still be represented in CLI history under an
 * alternate version or a renamed migration name. Never infer pending SQL from
 * one registry in isolation.
 */
const migrationHistoryNameAliases = new Map([
  // The CLI history row predates the final v4_ filename and uses the
  // admin_get_ prefix for the same moderation-context migration.
  ["admin_get_job_moderation_context_20261216150100", "v4_admin_job_moderation_context"],
]);

function migrationNameCandidates(value) {
  if (typeof value !== "string") return [];
  const raw = value.replace(/\\.sql$/, "");
  const withoutLeadingVersion = raw.replace(/^\\d{14}_/, "");
  const withoutTrailingVersion = withoutLeadingVersion.replace(/_\\d{14}$/, "");
  return [
    ...new Set(
      [
        raw,
        withoutLeadingVersion,
        withoutTrailingVersion,
        migrationHistoryNameAliases.get(raw),
        migrationHistoryNameAliases.get(withoutLeadingVersion),
        migrationHistoryNameAliases.get(withoutTrailingVersion),
      ].filter((candidate) => typeof candidate === "string" && candidate.length > 0),
    ),
  ];
}

/**
 * Compare repository files with both production histories without attempting
 * to infer whether SQL ran. The CLI history's version is canonical; name
 * aliases are used when versions differ because a migration was renamed or
 * reconciled under another timestamp.
 */
export function migrationRegistryAudit({ files, legacyLedgerIds, cliMigrations } = {}) {
  const fileSet = new Set((files ?? []).filter((name) => typeof name === "string"));
  const legacySet = new Set(
    (legacyLedgerIds ?? []).filter((name) => typeof name === "string"),
  );
  const historyRows = (cliMigrations ?? []).filter(
    (row) => row && typeof row.version === "string" && typeof row.name === "string",
  );
  const historyVersions = new Set(historyRows.map((row) => row.version));
  const historyNames = new Set(historyRows.flatMap((row) => migrationNameCandidates(row.name)));

  const matchesCliHistory = (file) => {
    const version = file.match(/^(\\d{14})_/u)?.[1];
    if (version && historyVersions.has(version)) return true;

    const stem = file.replace(/^\\d{14}_/u, "").replace(/\\.sql$/u, "");
    return migrationNameCandidates(stem).some((name) => historyNames.has(name));
  };

  const cliMatchedFiles = [...fileSet].filter(matchesCliHistory).sort();
  const legacyMissing = [...fileSet].filter((file) => !legacySet.has(file)).sort();
  const legacyMissingButCliMapped = legacyMissing.filter(matchesCliHistory);
  const missingFromBoth = legacyMissing.filter((file) => !matchesCliHistory(file));
  const legacyOnly = [...legacySet].filter((id) => !fileSet.has(id)).sort();
  const cliOnlyHistory = historyRows.filter(
    (row) =>
      ![...fileSet].some((file) => {
        const version = file.match(/^(\\d{14})_/u)?.[1];
        if (version && version === row.version) return true;
        const stem = file.replace(/^\\d{14}_/u, "").replace(/\\.sql$/u, "");
        const rowNames = new Set(migrationNameCandidates(row.name));
        return migrationNameCandidates(stem).some((name) => rowNames.has(name));
      }),
  );

  return {
    repoCount: fileSet.size,
    legacyCount: legacySet.size,
    cliHistoryCount: historyRows.length,
    cliMatchedFiles,
    legacyMissing,
    legacyMissingButCliMapped,
    missingFromBoth,
    legacyOnly,
    cliOnlyHistory,
  };
}

/**
 * Report registry differences, not migration execution conclusions.
 * Any file absent from both histories must be checked against its declared SQL
 * effects before it can be called pending, already applied, superseded or
 * intentionally removed.
 *
 * @param {{
 *   files?: string[],
 *   legacyLedgerIds?: string[],
 *   cliMigrations?: Array<{version?: string, name?: string}>,
 *   repoError?: string,
 *   legacyLedgerError?: string,
 *   cliHistoryError?: string
 * }} [observation]
 * @returns {{level: 'ok'|'warn', area: 'migrations', detail: string}|null}
 */
export function migrationRegistryFinding({
  files,
  legacyLedgerIds,
  cliMigrations,
  repoError,
  legacyLedgerError,
  cliHistoryError,
} = {}) {
  if (repoError) {
    return {
      level: "warn",
      area: "migrations",
      detail: `could not list the repo's migrations (${repoError})`,
    };
  }
  if (!Array.isArray(files)) return null;
  if (files.length === 0) {
    return {
      level: "warn",
      area: "migrations",
      detail: "found no migration files to compare against Production histories",
    };
  }
  if (legacyLedgerError) {
    return {
      level: "warn",
      area: "migrations",
      detail: `could not read the legacy filename ledger (${legacyLedgerError})`,
    };
  }
  if (!Array.isArray(legacyLedgerIds)) {
    return {
      level: "warn",
      area: "migrations",
      detail: "the legacy filename ledger was not read; registry agreement is unverified",
    };
  }
  if (cliHistoryError) {
    return {
      level: "warn",
      area: "migrations",
      detail: `could not read Supabase CLI migration history (${cliHistoryError}); legacy filename differences are not proof that SQL is pending`,
    };
  }
  if (!Array.isArray(cliMigrations)) {
    return {
      level: "warn",
      area: "migrations",
      detail: "Supabase CLI migration history was not read; registry agreement is unverified",
    };
  }

  const audit = migrationRegistryAudit({ files, legacyLedgerIds, cliMigrations });
  const consistent =
    audit.legacyMissing.length === 0 &&
    audit.missingFromBoth.length === 0 &&
    audit.legacyOnly.length === 0 &&
    audit.cliOnlyHistory.length === 0;

  if (consistent) {
    return {
      level: "ok",
      area: "migrations",
      detail: `both Production registries cover the repo (${audit.repoCount} migration files; ${audit.legacyCount} exact filenames; ${audit.cliHistoryCount} CLI history rows)`,
    };
  }

  const parts = [
    `repo ${audit.repoCount}`,
    `legacy exact-filename ledger ${audit.legacyCount}`,
    `Supabase CLI history ${audit.cliHistoryCount}`,
  ];
  if (audit.legacyMissing.length > 0) {
    parts.push(`${audit.legacyMissing.length} repo filenames absent from the legacy ledger`);
  }
  if (audit.legacyMissingButCliMapped.length > 0) {
    parts.push(`${audit.legacyMissingButCliMapped.length} of those are mapped by CLI version/name`);
  }
  if (audit.missingFromBoth.length > 0) {
    parts.push(
      `${audit.missingFromBoth.length} files are not represented in either registry (${audit.missingFromBoth.slice(-3).reverse().join(", ")})`,
    );
  }
  if (audit.legacyOnly.length > 0) {
    parts.push(`${audit.legacyOnly.length} legacy entries have no repository file`);
  }
  if (audit.cliOnlyHistory.length > 0) {
    parts.push(`${audit.cliOnlyHistory.length} CLI history rows have no repository file/name match`);
  }

  return {
    level: "warn",
    area: "migrations",
    detail: `registry audit: ${parts.join("; ")}. Registry gaps alone do not prove that SQL is unapplied; verify live SQL effects before classifying or repairing history.`,
  };
}

export function duplicateConstraintFinding({ rows, readError } = {}) {
  if (readError) return null;
  if (!Array.isArray(rows)) return null;
  if (rows.length === 0) {
    return {
      level: 'ok',
      area: 'schema',
      detail: 'no table in public carries two constraints with the same definition',
    };
  }
  const named = rows
    .map((row) => {
      const table = typeof row?.table === 'string' ? row.table : '?';
      const copies = Number.isFinite(row?.copies) ? row.copies : '?';
      return `${table} (x${copies})`;
    })
    .slice(0, 3)
    .join(', ');
  const more = rows.length > 3 ? ` and ${rows.length - 3} more` : '';
  return {
    level: 'warn',
    area: 'schema',
    detail: `duplicate constraint definitions in public: ${named}${more} — a rewrite that renamed a constraint left the auto-named twin behind`,
  };
}

/**
 * Turn a cron-retention observation into a finding, or `null` when the caller
 * gave no observation to report.
 *
 * The notification worker is scheduled once a minute and `pg_cron` records every
 * execution in `cron.job_run_details`, but the version the hosted project ships
 * (1.6.4) has no retention setting — `cron.alter_job` has no retention argument
 * and `cron.job` has no `job_run_details_retention` column — so nothing prunes
 * the log. It grew to 26 MB, over half of the free-plan database, before
 * `20261114120000_v4_cron_job_run_details_retention.sql` added a job to reclaim
 * it. Because the schedule lives only in Production (`production-launch.md` §4,
 * an operator step) and the local stack has no `pg_cron`, the repository's own
 * pgTAP suite cannot assert this: only a live read of `cron.job` can confirm a
 * scheduled job prunes its own history, so that is what this check does.
 *
 * The invariant is "the log is bounded", not "every job prunes it": the worker's
 * command posts an HTTP request and never names the table, so the retention job
 * is a *sibling* that reclaims the history for all jobs. The check therefore
 * asks whether *any* scheduled command names `cron.job_run_details`, and warns
 * only when none does — the state in which the log grows without bound. A `warn`
 * names every scheduled job and reports the current log size so the operator has
 * something to act on. `null` is reserved for the states that carry no evidence:
 * no `jobs` array (caller misuse) and a `readError` (the Management API could not
 * be read, so the check proves nothing and must stay silent rather than green).
 *
 * @param {{jobs?: Array<{jobid?: number, jobname?: string, command?: string}>, runDetails?: {rows?: number, sizeBytes?: number}, readError?: string}} [observation]
 * @returns {{level: 'ok'|'warn', area: 'cron', detail: string}|null}
 */
export function cronRetentionFinding({ jobs, runDetails, readError } = {}) {
  if (readError) return null;
  if (!Array.isArray(jobs)) return null;
  if (jobs.length === 0) {
    return { level: 'ok', area: 'cron', detail: 'no pg_cron job is scheduled' };
  }
  const pruners = jobs.filter((job) => commandPrunesRunDetails(job?.command));
  if (pruners.length > 0) {
    const names = pruners.map(jobName).slice(0, 3).join(', ');
    const more = pruners.length > 3 ? ` and ${pruners.length - 3} more` : '';
    return {
      level: 'ok',
      area: 'cron',
      detail: `${jobs.length} scheduled job(s); cron.job_run_details is pruned by ${names}${more}`,
    };
  }
  const named = jobs.map(jobName).slice(0, 3).join(', ');
  const more = jobs.length > 3 ? ` and ${jobs.length - 3} more` : '';
  const size = describeRunDetails(runDetails);
  return {
    level: 'warn',
    area: 'cron',
    detail: `no scheduled job prunes cron.job_run_details (${named}${more})${size} — the log grows without bound on the free plan`,
  };
}

/** A job's name, falling back to its id when the name is missing or empty. */
function jobName(job) {
  return typeof job?.jobname === 'string' && job.jobname ? job.jobname : `job ${job?.jobid ?? '?'}`;
}

/**
 * Whether a `cron.job` command reclaims run history.
 *
 * The only way to prune `cron.job_run_details` from a scheduled command is to
 * name the table, so a command that mentions it does so. Matching the name rather
 * than parsing SQL keeps this robust to the delete's shape while still catching
 * the one thing it must: a job that never touches the log.
 */
function commandPrunesRunDetails(command) {
  return typeof command === 'string' && command.includes('job_run_details');
}

/** A `; cron.job_run_details holds N row(s) (M MB)` suffix, or `''` when unknown. */
function describeRunDetails(runDetails) {
  if (!runDetails || !Number.isFinite(runDetails.rows)) return '';
  const size = Number.isFinite(runDetails.sizeBytes)
    ? ` (${formatBytes(runDetails.sizeBytes)})`
    : '';
  return `; cron.job_run_details holds ${runDetails.rows} row(s)${size}`;
}

/** Bytes as a compact `MB`/`kB`/`B` string for a one-line detail. */
function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}
