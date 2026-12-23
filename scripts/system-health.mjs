#!/usr/bin/env node
/**
 * System health check — production and CI monitoring.
 *
 * It answers the question "is the system actually running and making progress":
 * is the scheduled check firing, are PRs moving, is anything stuck, is any
 * workflow red on `main`, is the origin serving, and is the live build current.
 * It is the difference between "the system is running" and "the system is making
 * progress".
 *
 * Exit code is non-zero when something needs attention, so a scheduled run can
 * alert on it.
 *
 * Usage: node scripts/system-health.mjs [--json]
 */

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

import { classifyCronFreshness, classifyProductionProbe, classifyRedRuns, classifyTokenProbe, cronRetentionFinding, deployEvidenceFinding, duplicateConstraintFinding, migrationRegistryFinding, queueGlobalGates, redPullRequests, redRunsOnMain, stuckPullRequests, supabaseTokenProblem } from './system-health-core.mjs';

const REPO = 'cenkmenk71-max/isbulkktc';
const SUPABASE_PROJECT_REF = process.env.SUPABASE_PROJECT_REF ?? 'uwmhquvzbilbfzdrlxmb';
const VERCEL_API = 'https://api.vercel.com';
const asJson = process.argv.includes('--json');

function gh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    env: {
      ...process.env,
      GH_TOKEN:
        process.env.GITHUB_PERSONAL_ACCESS_TOKEN ?? process.env.GH_TOKEN,
    },
  }).trim();
}

/**
 * How many jobs a run actually started.
 *
 * A scheduled run GitHub reports as failed but never picked up has zero jobs.
 * Returns `null` when the lookup fails so the caller treats the run as real
 * rather than silently dropping a genuine red.
 */
function jobCountOf(runId) {
  try {
    return Number(
      gh(['api', `repos/${REPO}/actions/runs/${runId}/jobs`, '--jq', '.total_count']),
    );
  } catch {
    return null;
  }
}

/**
 * Workflow IDs that still exist and are enabled in this repository.
 * A missing/malformed inventory returns null so the caller can fail closed.
 */
function readActiveWorkflowIds() {
  try {
    const ids = JSON.parse(
      gh([
        'api',
        `repos/${REPO}/actions/workflows?per_page=100`,
        '--jq',
        '[.workflows[] | select(.state == "active") | .id]',
      ]),
    );
    return Array.isArray(ids) && ids.length > 0 ? ids.map(String) : null;
  } catch {
    return null;
  }
}

/**
 * Read one latest completed main run for each active workflow ID. This avoids
 * the global 100-run window hiding an older but still-current workflow.
 */
function readLatestCompletedMainRuns(workflowIds) {
  const runs = [];
  for (const workflowId of workflowIds) {
    const latest = JSON.parse(
      gh([
        'api',
        `repos/${REPO}/actions/workflows/${workflowId}/runs?branch=main&status=completed&per_page=1`,
        '--jq',
        '[.workflow_runs[] | {name: .name, conclusion: .conclusion, status: .status, createdAt: .created_at, databaseId: .id, workflowDatabaseId: .workflow_id}]',
      ]),
    );
    if (!Array.isArray(latest)) {
      throw new Error(`GitHub returned an invalid workflow-run list for workflow ${workflowId}`);
    }
    runs.push(...latest);
  }
  return runs;
}

/** Broad fallback used only if the current workflow inventory/read is unknown. */
function readBroadMainRuns() {
  return JSON.parse(
    gh([
      'run',
      'list',
      '--branch',
      'main',
      '--limit',
      '100',
      '--json',
      'name,conclusion,status,createdAt,databaseId',
    ]),
  );
}

/**
 * Probe the production origin and report its real status.
 *
 * None of the GitHub-derived checks above can tell that the site is *gone*: a
 * red workflow names a symptom, and the origin can answer 402 to every visitor
 * while the Actions tab only shows a scheduled job failing. On 2026-11-10 the
 * site returned `402 DEPLOYMENT_DISABLED` (Vercel account blocked/over quota)
 * and this check never said so. Read the origin directly.
 *
 * The probe is a HEAD with a bounded timeout; the verdict is decided by the pure
 * `classifyProductionProbe`, so the classification is unit-tested and this only
 * fetches. A network error is a warning, not a failure — the probe has no
 * evidence the site is down, only that it could not look.
 */
async function probeProduction() {
  const origin = process.env.HEALTH_ORIGIN || 'https://isbulkktc.com';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(origin, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    return classifyProductionProbe({
      status: response.status,
      vercelError: response.headers.get('x-vercel-error'),
    });
  } catch (error) {
    return classifyProductionProbe({ networkError: String(error?.message ?? error) });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the Supabase Management API accepts the token for our project.
 *
 * `GET /v1/projects/{ref}` is the cheapest authenticated call — the exact API
 * #209 used to show the 401 — so a 200 proves the token is usable and a
 * 401/403 proves it is not. Returns the verdict from the pure
 * `classifyTokenProbe`; this only fetches, so a network failure is a warning
 * and never a false red.
 */
async function probeSupabaseToken(token, projectRef) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    return classifyTokenProbe({ status: response.status });
  } catch (error) {
    return classifyTokenProbe({ networkError: String(error?.message ?? error) });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The commit the live origin reports it was built from, or `null` if it cannot
 * be read. Used only to compare against the default branch head; a failure here
 * is "could not verify", never evidence of a stale deploy.
 *
 * Also reports whether the origin *blocked* the probe (Cloudflare answers
 * datacenter IPs, including GitHub runners, with 403). That flag separates "the
 * site is unreachable from here" from "the site answered but had nothing to
 * say", which decides whether an unmeasurable deploy is this environment's known
 * blind spot or an unexpected one.
 */
async function fetchLiveCommit() {
  const origin = process.env.HEALTH_ORIGIN || 'https://isbulkktc.com';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${origin}/api/build-info`, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 403 || response.status === 429) {
      return { commit: null, blocked: true };
    }
    if (!response.ok) return { commit: null, blocked: false };
    const body = await response.json();
    return { commit: typeof body?.commit === 'string' ? body.commit : null, blocked: false };
  } catch {
    return { commit: null, blocked: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The commit behind the deployment the Vercel production alias points at, or
 * `null` when the token is absent or the API cannot answer.
 *
 * This is the second channel for the same question `fetchLiveCommit` asks. The
 * origin channel is blocked from CI by Cloudflare's 403, so without this the
 * hourly check can never measure deploy freshness where it runs (#590). Mirrors
 * `verify-production-deployment.mjs`'s `resolveVercelContext` + alias read, but
 * only reads — it needs no polling, just the current alias.
 *
 * `configured` distinguishes "no token" from "token set but the API gave no
 * commit", so the caller can tell a plain missing-secret situation (expected in
 * this environment) from a real API problem.
 */
async function fetchVercelCommit() {
  const token = (process.env.VERCEL_TOKEN || '').trim();
  if (!token) return { commit: null, configured: false };
  const teamSlug = process.env.VERCEL_TEAM_SLUG || 'orijin1';
  const projectName = process.env.VERCEL_PROJECT || 'isbulkktc';
  const get = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    const teams = await get(`${VERCEL_API}/v2/teams?limit=100`);
    const team = (teams?.teams ?? []).find((entry) => entry.slug === teamSlug);
    if (!team) return { commit: null, configured: true };
    const project = await get(
      `${VERCEL_API}/v9/projects/${encodeURIComponent(projectName)}?teamId=${team.id}`,
    );
    const liveUid = project?.targets?.production?.id;
    if (!liveUid) return { commit: null, configured: true };
    const detail = await get(`${VERCEL_API}/v13/deployments/${liveUid}?teamId=${team.id}`);
    if (detail?.readyState !== 'READY') return { commit: null, configured: true };
    const commit = typeof detail?.meta?.githubCommitSha === 'string' ? detail.meta.githubCommitSha : null;
    return { commit, configured: true };
  } catch {
    return { commit: null, configured: true };
  }
}

/** The default branch head, or `null` when GitHub cannot be asked. */
function mainCommitSha() {
  try {
    return gh(['api', `repos/${REPO}/commits/main`, '--jq', '.sha']);
  } catch {
    return null;
  }
}

/** The repo's migration filenames, or an `error` string when the directory cannot be read. */
function readMigrationFiles() {
  try {
    const files = readdirSync(new URL('../supabase/migrations', import.meta.url)).filter((name) =>
      name.endsWith('.sql'),
    );
    return { files };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

/**
 * Read the applied-migration ledger from the hosted project, or report why not.
 *
 * The ledger lives only in Production — `public._applied_migrations`, created by
 * the deploy tooling out of band (see `docs/runbooks/production-launch.md` §2) —
 * so the Management API is the only way to read it from here. The read-only
 * endpoint runs the query as `supabase_read_only_user`, exactly the access this
 * needs: a `select` on one table and never a write. A failed read returns an
 * `error` string the caller surfaces as a warning rather than silently dropping
 * the check.
 */
async function readMigrationLedger(token, projectRef) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(
      `https://api.supabase.com/v1/projects/${projectRef}/database/query/read-only`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'select id from public._applied_migrations order by id' }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      return { error: `Management API answered HTTP ${response.status}` };
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) return { error: 'Management API returned no rows array' };
    return { ledgerIds: rows.map((row) => row?.id).filter((id) => typeof id === 'string') };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read Supabase CLI's canonical version/name history alongside the legacy
 * exact-filename ledger. The read-only role has SELECT on this schema; this
 * query is read-only and never invokes migration repair or db push.
 */
async function readSupabaseMigrationHistory(token, projectRef) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(
      `https://api.supabase.com/v1/projects/${projectRef}/database/query/read-only`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          query: 'select version, name from supabase_migrations.schema_migrations order by version',
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      return { error: `Management API answered HTTP ${response.status}` };
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) return { error: 'Management API returned no rows array' };
    return {
      migrations: rows
        .filter((row) => typeof row?.version === 'string' && typeof row?.name === 'string')
        .map((row) => ({ version: row.version, name: row.name })),
    };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read the duplicate-constraint groups from the hosted project, or report why
 * not.
 *
 * A constraint can be duplicated only in Production when a migration was
 * *rewritten*: the version that first ran created an auto-named constraint, and
 * the committed version drops a differently-named one before re-adding it, so a
 * database that ran the first version keeps both. The repository's pgTAP suite
 * rebuilds from the committed files and therefore never sees the twin, so this
 * must be read live. The read-only endpoint runs as `supabase_read_only_user` —
 * a `select` on `pg_constraint` and nothing more.
 */
async function readDuplicateConstraints(token, projectRef) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(
      `https://api.supabase.com/v1/projects/${projectRef}/database/query/read-only`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          query:
            "select conrelid::regclass::text as table, pg_catalog.pg_get_constraintdef(oid) as definition, pg_catalog.count(*)::int as copies from pg_catalog.pg_constraint where connamespace = 'public'::regnamespace group by conrelid, pg_catalog.pg_get_constraintdef(oid) having pg_catalog.count(*) > 1 order by 1, 2",
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      return { error: `Management API answered HTTP ${response.status}` };
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) return { error: 'Management API returned no rows array' };
    return { rows };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read the scheduled pg_cron jobs and their run-log size, or report why not.
 *
 * The notification worker's schedule lives only in Production — an operator runs
 * `cron.schedule` per `production-launch.md` §4 — so no committed file describes
 * it and the local stack (no `pg_cron`) cannot assert it. The only place to see
 * whether a scheduled job reclaims its own run history is the live catalogue,
 * which the Management API exposes. The read-only endpoint runs as
 * `supabase_read_only_user`, which holds `USAGE` on the `cron` schema and
 * `SELECT` on both tables; the query reads and never writes.
 */
async function readCronJobs(token, projectRef) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(
      `https://api.supabase.com/v1/projects/${projectRef}/database/query/read-only`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          query:
            "select (select coalesce(json_agg(json_build_object('jobid', jobid, 'jobname', jobname, 'command', command) order by jobid), '[]'::json) from cron.job) as jobs, (select json_build_object('rows', count(*), 'sizeBytes', pg_total_relation_size('cron.job_run_details')) from cron.job_run_details) as run_details",
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      return { error: `Management API answered HTTP ${response.status}` };
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { error: 'Management API returned no rows array' };
    }
    const [row] = rows;
    return { jobs: row?.jobs, runDetails: row?.run_details };
  } catch (error) {
    return { error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

const findings = [];
function note(level, area, detail) {
  findings.push({ level, area, detail });
}

// 1. Is the scheduled health check actually firing? Compare the newest run to now.
const runs = JSON.parse(
  gh([
    'run',
    'list',
    '--workflow',
    'system-health.yml',
    '--limit',
    '5',
    '--json',
    'createdAt,conclusion,status',
  ]),
);
if (runs.length === 0) {
  note('fail', 'cron', 'no system-health run has ever completed');
} else {
  const newest = new Date(runs[0].createdAt);
  const minutes = (Date.now() - newest.getTime()) / 60000;
  const freshness = classifyCronFreshness(minutes);
  if (freshness) {
    note(freshness.level, 'cron', freshness.detail);
  } else {
    note('warn', 'cron', `unreadable last-run time (${runs[0].createdAt})`);
  }
  const failed = runs.filter((r) => r.conclusion && r.conclusion !== 'success');
  if (failed.length > 0) {
    note('warn', 'cron', `${failed.length} of the last ${runs.length} runs did not succeed`);
  }
}

// 2. PRs that need a human. The system cannot fix these; they must be loud.
const prs = JSON.parse(
  gh([
    'pr',
    'list',
    '--state',
    'open',
    '--limit',
    '50',
    '--json',
    'number,headRefName,mergeStateStatus,labels,createdAt,statusCheckRollup',
  ]),
);
const stalled = prs.filter((p) => {
  const labels = (p.labels ?? []).map((l) => l.name ?? l);
  return labels.includes('agent:blocked') || labels.includes('agent:hold');
});
if (stalled.length > 0) {
  note(
    'warn',
    'stalled PRs',
    `${stalled.length}: ${stalled.map((p) => `#${p.number}`).join(', ')} need a human`,
  );
}
const stuck = stuckPullRequests(prs);
if (stuck.length > 0) {
  note(
    'warn',
    'old PRs',
    `${stuck.length} open >3h and not CLEAN: ${stuck.map((p) => `#${p.number}`).join(', ')}`,
  );
}
// A PR blocked by a red check is the "all moving" lie: it is old and not CLEAN
// but `stuckPullRequests` cannot say why. Name the gate that refuses it.
const redPRs = redPullRequests(prs);
if (redPRs.length > 0) {
  note(
    'warn',
    'blocked PRs',
    `${redPRs.length} open with a red check (cannot merge): ${redPRs
      .map((p) => `#${p.number} (${p.redChecks.join(', ')})`)
      .join('; ')}`,
  );
}
// A check red on more than one PR is not that PR's failure: it is a shared
// gate (one that scans the whole queue) freezing every PR behind one mistake.
// Name it once, so the operator fixes the cause instead of chasing N
// unrelated reds.
for (const gate of queueGlobalGates(prs)) {
  note(
    'warn',
    'queue-global gate',
    `${gate.check} is red on ${gate.prs.length} PRs (${gate.prs
      .map((n) => `#${n}`)
      .join(', ')}): one mistake freezes the whole queue — fix the cause, not each PR`,
  );
}
if (prs.length === 0) note('ok', 'PRs', 'none open');
else if (stalled.length === 0 && stuck.length === 0 && redPRs.length === 0) {
  note('ok', 'PRs', `${prs.length} open, all moving`);
}

// 3. Any red workflow on the default branch: the harness itself broken.
//
// Filter against currently active GitHub Actions workflow IDs. Historical
// failures from deleted/disabled workflows are not active CI gates. Every
// active workflow is queried by ID so the global 100-run window cannot hide it.
// Any failed inventory/read falls back to the conservative unfiltered history.
const activeWorkflowIds = readActiveWorkflowIds();
let branchRuns;
let redRunCandidates;
if (activeWorkflowIds) {
  try {
    branchRuns = readLatestCompletedMainRuns(activeWorkflowIds);
    redRunCandidates = redRunsOnMain(branchRuns, activeWorkflowIds);
  } catch (error) {
    note(
      'warn',
      'main CI inventory',
      `could not read every active workflow's latest completed run; using conservative history view (${String(error?.message ?? error)})`,
    );
    branchRuns = readBroadMainRuns();
    redRunCandidates = redRunsOnMain(branchRuns);
  }
} else {
  note('warn', 'main CI inventory', 'could not read active GitHub Actions workflows; using conservative history view');
  branchRuns = readBroadMainRuns();
  redRunCandidates = redRunsOnMain(branchRuns);
}
const redRuns = redRunCandidates.map((run) => ({
  ...run,
  // 0 jobs = the run never started (glitch). `null` = the lookup failed, which
  // `classifyRedRuns` treats as real so a red is never silently dropped.
  jobCount: jobCountOf(run.databaseId),
}));
const { real: red, glitches } = classifyRedRuns(redRuns);
if (branchRuns.length === 0) {
  note('warn', 'main CI', 'no runs found on main');
} else if (red.length > 0) {
  note('fail', 'main CI', `${red.length} workflow(s) red on main: ${red.join(', ')}`);
} else if (glitches.length > 0) {
  note(
    'warn',
    'main CI',
    `${glitches.length} transient 0-job run(s) on main (GitHub glitch, not a real failure): ${glitches.join(', ')}`,
  );
} else {
  note('ok', 'main CI', `every workflow on main is green`);
}

// 3b. The production origin itself. A red workflow is a symptom; "the site is
// down" is a finding, and only the origin can answer it. See probeProduction.
const production = await probeProduction();
note(production.level, 'production', production.detail);

// 3c. Is the live build the one we just merged? "Serving HTTP 200" hides a stale
// deploy: on 2026-11-10 the origin was four commits behind `main` (the new
// Vercel account has no Git auto-deploy, #547) while every GitHub-derived check
// read green. Compare the origin's build-info commit to the default branch head.
//
// The origin channel is blocked from GitHub runners (Cloudflare answers those
// IPs with 403), so a second channel carries the verdict from CI exactly as
// `verify-production-deployment.mjs` does: the Vercel API's production alias.
// Without it the hourly check was blind where it runs (#590) — `deployEvidenceFinding`
// decides from both, and an unmeasurable deploy with no token is an `info` line,
// not the permanent warning that buried the real signal.
const httpBuild = await fetchLiveCommit();
// Only ask the Vercel API when the origin channel could not answer — it is the
// fallback, not a second opinion, and the origin proves reachability when it can.
const vercelBuild = httpBuild.commit
  ? { commit: null, configured: Boolean((process.env.VERCEL_TOKEN || '').trim()) }
  : await fetchVercelCommit();
const deployFinding = deployEvidenceFinding({
  httpCommit: httpBuild.commit,
  httpBlocked: httpBuild.blocked,
  vercelCommit: vercelBuild.commit,
  vercelConfigured: vercelBuild.configured,
  mainCommit: mainCommitSha(),
});
if (deployFinding) note(deployFinding.level, deployFinding.area, deployFinding.detail);

// 4. Runs held for approval: invisible unless asked for.
const held = gh(['api', `repos/${REPO}/actions/runs?status=action_required&per_page=20`, '--jq', '.total_count']);
if (Number(held) > 0) {
  note('warn', 'held runs', `${held} run(s) waiting for approval`);
} else {
  note('ok', 'held runs', 'none waiting');
}

// 5. Secrets that must be usable here. The Management API token is the only
//    way to read production logs, so a wrong-shaped value makes every diagnosis
//    blind while looking like a service outage (#209: a bare UUID answered
//    `401 {"message":"JWT could not be decoded"}`, and the same value had been
//    copied into RESEND_API_KEY — #186). A missing value is not flagged: CI runs
//    this with only GH_TOKEN, and "not configured here" is not a misconfig.
const tokenProblem = supabaseTokenProblem({
  token: process.env.SUPABASE_ACCESS_TOKEN,
  resendKey: process.env.RESEND_API_KEY,
});
// Set only when the Management API accepts the token; the ledger check (step 6)
// needs a read it can actually make.
let tokenAuthenticated = false;
if (tokenProblem) {
  note(tokenProblem.status === 'present' ? 'ok' : 'fail', 'secrets', tokenProblem.reason);
  // A well-shaped token can still be revoked or expired (#209 one level down):
  // the shape check cannot see that, so only a correctly-shaped token is put to
  // the API and its answer is what decides. The ref is interpolated so the URL
  // documents which project the call is about.
  if (tokenProblem.status === 'present') {
    const verdict = await probeSupabaseToken(
      process.env.SUPABASE_ACCESS_TOKEN,
      SUPABASE_PROJECT_REF,
    );
    if (verdict) note(verdict.level, 'supabase', verdict.reason);
    tokenAuthenticated = verdict?.level === 'ok';
  }
}

// 6. Migration registry audit. Production has two distinct histories:
//    - public._applied_migrations: exact repository filenames (legacy deploy ledger)
//    - supabase_migrations.schema_migrations: Supabase CLI version/name history
//    A file missing from the first can still be represented by an alternate
//    version/name in the second. Neither difference alone proves SQL is pending.
//    Read both in parallel and report unresolved files for manual SQL-effect
//    verification; this step never writes either registry or applies migrations.
if (tokenAuthenticated) {
  const repo = readMigrationFiles();
  const [legacyLedger, cliHistory] = await Promise.all([
    readMigrationLedger(process.env.SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF),
    readSupabaseMigrationHistory(process.env.SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF),
  ]);
  const finding = migrationRegistryFinding({
    files: repo.files,
    repoError: repo.error,
    legacyLedgerIds: legacyLedger.ledgerIds,
    legacyLedgerError: legacyLedger.error,
    cliMigrations: cliHistory.migrations,
    cliHistoryError: cliHistory.error,
  });
  if (finding) note(finding.level, finding.area, finding.detail);
}

// 7. Duplicate-constraint integrity: no table in `public` may carry two
//    constraints with the same definition. The pgTAP ratchet
//    (`supabase/tests/database/constraint_hygiene.test.sql`) guards a schema
//    rebuilt from the committed migrations, but a migration that was *rewritten*
//    after it first ran can leave an auto-named twin in Production that no
//    committed file creates — the drift this check exists to catch. Gated on a
//    token the API already accepted, so a rejected token does not also produce a
//    second, misleading warning. WARN, never FAIL — the duplicate costs a second
//    predicate evaluation per write and a schema delta, not a broken system.
if (tokenAuthenticated) {
  const duplicates = await readDuplicateConstraints(
    process.env.SUPABASE_ACCESS_TOKEN,
    SUPABASE_PROJECT_REF,
  );
  const finding = duplicateConstraintFinding({
    rows: duplicates.rows,
    readError: duplicates.error,
  });
  if (finding) note(finding.level, finding.area, finding.detail);
}

// 8. Cron retention: every scheduled pg_cron job must reclaim its own run
//    history. The notification worker fires once a minute and pg_cron 1.6.4 — the
//    version the hosted project ships — has no retention setting, so without a
//    pruning job `cron.job_run_details` grows without bound; it reached 26 MB,
//    over half the free-plan database, before
//    20261114120000_v4_cron_job_run_details_retention.sql bounded it. The
//    schedule lives only in Production, so the local pgTAP suite cannot assert
//    this; only a live read of `cron.job` can. Gated on a token the API already
//    accepted, so a rejected token does not also produce a second, misleading
//    warning. WARN, never FAIL — an unbounded log is a latent disk-exhaustion
//    risk, not a broken system today.
if (tokenAuthenticated) {
  const cron = await readCronJobs(process.env.SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF);
  const finding = cronRetentionFinding({
    jobs: cron.jobs,
    runDetails: cron.runDetails,
    readError: cron.error,
  });
  if (finding) note(finding.level, finding.area, finding.detail);
}

// `info` is a level below `warn`: a row that prints for the operator's eyes but
// is not a problem with the system. The deploy line uses it for the known
// "unmeasurable from CI, no VERCEL_TOKEN" state so that state stays visible
// without a permanent warning (see `deployEvidenceFinding`).
const ICON = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL', info: 'INFO' };
if (asJson) {
  console.log(JSON.stringify(findings, null, 2));
} else {
  for (const f of findings) {
    console.log(`  ${ICON[f.level] ?? f.level.toUpperCase()} ${f.area.padEnd(12)} ${f.detail}`);
  }
}

const bad = findings.filter((f) => f.level === 'fail').length;
const warn = findings.filter((f) => f.level === 'warn').length;
if (!asJson) console.log(`\n${bad} failure(s), ${warn} warning(s)`);
process.exit(bad > 0 ? 1 : 0);
