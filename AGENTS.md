# AGENTS.md

## Project: isbulkktc — Northern Cyprus (KKTC) job & career platform

Next.js 16 (App Router) + TypeScript + next-intl + Supabase. Tests: Playwright
E2E, `node:test` unit tests, pgTAP database suites.

## Package manager

Use `bun` only. Never use `npm`, `npx`, or `yarn`. The lockfile is `bun.lock`;
`npm ci` fails against it. All verification commands in this file use `bun`.

## Verify before pushing

`.github/workflows/ci.yml` is the authoritative CI definition. It triggers on
`pull_request` and runs static checks, one local Supabase/pgTAP job, four
Playwright E2E shards, then the `Quality, database and E2E` aggregator. The
aggregator succeeds only when every dependency job succeeds. A feature-branch
push alone does not run this CI workflow. A push to `main` runs separate
production-deployment verification; it is not a substitute for the PR quality
suite.

Main branch metadata currently marks the branch as protected. The last recorded
status-check-policy snapshot (2026-11-30) reported enforcement off and no
required contexts; that point-in-time result is not proof of today's effective
rules. Before relying on merge gates, inspect the current branch protection and
repository/organization rulesets. Do not infer a required check from a workflow
comment or job name. Never direct-push to `main` or bypass protections.

Local verification and CI intentionally use different E2E server modes.
`bun run test:e2e` locally uses the Playwright config's default development
server (`bun run dev`, isolated under `.next-playwright`); it does not by
itself test the standalone production server. CI starts the seeded local
Supabase stack, builds the standalone production output, runs the four shards
against `node .next/standalone/server.js`, and stops the stack. Keep these
claims aligned with `playwright.config.ts` and `.github/workflows/ci.yml`.

Run locally in this order:

- `bun run lint`
- `bun run typecheck`
- `bun run check:frontend-source`
- `bun run test:unit`
- `bun run test:security`
- `bun run test:integration`
- `bun run db:start` (start the isolated local Supabase stack)
- `bun run test:db` (pgTAP against that local stack)
- `bun run db:stop` (only stop a stack started by this task)
- `bun run build`
- `bun run test:lighthouse` (mobile Lighthouse baseline; requires a production build and test environment)
- `bun run test:e2e` (local development-server mode; see above)


`test:db` and `test:e2e` require infrastructure. Before declaring a tool or
service unavailable, inspect the active host, installed tools, repository
scripts and documented setup. On Windows, test the documented Ubuntu 24.04
WSL2 Docker Engine route first. Keep pgTAP on the local Supabase stack; hosted
production reads are not a substitute. Report passed, failed, skipped and
not-run checks distinctly. Never point test suites at production data or report
an unexecuted check as passing.

Run the narrow relevant checks and inspect their complete result before
claiming anything passed.

## Next.js 16

This is NOT the Next.js you know — read the installed guide under
`node_modules/next/dist/docs/` before changing framework behavior; the installed
version is authoritative, not generic or older examples.

- Keep pages and data access server-side by default. Add `"use client"` only for
  actual browser interaction; never import server-only modules into client code.
- Treat every Server Action and Route Handler as a public, untrusted request:
  parse all input, verify the user with Supabase Auth, and authorize the
  requested resource on the server.
- Use the DAL for trusted user identity and narrow DTOs. Proxy cookie refresh is
  not an authorization check; do not gate private data with client state or
  claims alone.
- Use the Next.js 16 `proxy.ts` convention; do not create deprecated
  `middleware.ts` files. Handle `redirect()` outside `try` blocks because it
  throws to terminate control flow.
- Read request-time auth/cookies in dynamic routes; do not statically prerender
  or cache authenticated pages across users.
- Preserve dynamic rendering for user-specific routes; isolate browser
  interaction in the smallest Client Component; keep secrets/database access
  server-only.

## Deep audit workflow

Use when asked to deep-search, thoroughly audit, find mistakes, bugs, security
or logical flaws, or verify that implemented features really work.

1. Establish the requested scope and the authoritative spec. For this project,
   V4 (`docs/architecture-v4.md`) is the only architecture source; separate
   implementation status from planned requirements.
2. Trace reachable user workflows end to end: route/UI → form/action/handler →
   schema → server authentication/DAL → database function/grants/RLS → test
   coverage.
3. Search for callers, route targets and competing configuration; read complete
   relevant file ranges before judging behavior.
4. Check concrete edge cases and threat boundaries: anonymous/other-user access,
   suspended status, duplicate submissions, malformed input, redirects/cookies,
   unhandled errors and missing configuration.
5. Execute the narrow relevant test/lint/type/build command. Do not substitute
   source-pattern matches for runtime evidence or claim unavailable integrations
   were verified.
6. Fix only confirmed defects in scope when implementation is requested. Add a
   regression test and rerun verification.
7. Report findings by severity with absolute file/line links and evidence; list
   planned-but-disabled features and infrastructure blockers separately. Do not
   call an audit a security certification.

## V4 Reviewer (read-only)

Review only; do not edit files or run commands.

1. Use `docs/architecture-v4.md` as the sole product/security authority and
   `docs/architecture.md` as implementation status.
2. Trace concrete behavior through UI, server action/handler, DAL, PostgreSQL
   grants/RLS/RPC and tests. Do not infer a vulnerability from naming alone.
3. Prioritize reproducible bugs and cross-account access. Give exact absolute
   file and line references, impact, and confidence.
4. Distinguish confirmed issues, design tradeoffs, and planned/disabled scope.
   Do not report an emulator as real Supabase validation or claim certification.
5. Return only actionable findings; if no finding is evidenced, say so and state
   what was not verified.

## Supabase / database

Follow V4 (`docs/architecture-v4.md` is the sole product/security authority;
`docs/architecture.md` is implementation status). Migrations are additive and
explicit.

- For each new table/function, inspect default privileges and grant the minimum
  required columns/operations. Enable RLS and add positive and negative tests
  for anon, owner, unrelated users, company members, and privileged actors as
  applicable.
- Keep `SECURITY DEFINER` functions narrowly scoped with `SET search_path = ''`,
  fully qualified objects, authenticated active-user checks, validated input, and
  revoked default/public execution.
- Never let clients assign platform roles, verification, payment state, balance,
  actor IDs, or company membership roles. Couple sensitive multi-row mutations in
  one database transaction and emit redacted audit data.
- Do not add permissive Storage policies before ownership, scanning, access, and
  retention controls are implemented.
- `revoke … from public` does not revoke `anon`/`authenticated`. Supabase's
  `pg_default_acl` grants EXECUTE on every new `public` function to `anon`,
  `authenticated`, and `service_role` explicitly. Always `revoke … from public,
  anon, authenticated` and grant back only the roles that need it.
- Exceptions: `is_valid_company_categories` and
  `is_valid_candidate_profile_section` are IMMUTABLE CHECK validators; a CHECK
  expression runs with the caller's privileges, so revoking them breaks every
  INSERT with `42501`. `supabase/tests/database/function_privileges.test.sql`
  ratchets the whole set by full signature — add any deliberately client-callable
  function there or CI fails.
- pgTAP suites must be independent of the seed. `supabase/seed-source-jobs.sql`
  commits real source listings before `supabase test db` runs. Suites that count
  or free-text-search `public.jobs` must clear committed source data at the start
  of their transaction:
  `delete from public.job_source_imports; delete from public.jobs where
  publication_source = 'source_site'; delete from public.companies where slug
  like 'source-%';`. The transaction rolls back.
- Run `bun run db:start`, `bun run test:db` against the real local Supabase
  stack, and `bun run db:stop` only when this task started the stack. On Windows,
  use the documented WSL2 Docker Engine route in `docs/developer-tooling.md`.
  Live-production SQL reads do not replace local pgTAP validation.
- The hosted Supabase MCP exposes account-level and project-level tools by
  design. The isbulKKTC project (`uwmhquvzbilbfzdrlxmb`, organization and region
  verified from the live account) is the primary project, not an exclusive
  scope. Before every operation, verify the exact organization/project/ref and
  environment. Other accessible projects must never be selected by guess;
  production writes, destructive/reset commands and deployments still require
  explicit authorization for that specific target and action.

## Testing

- Match the test to the behavior: schema/edge cases in unit tests, authorization
  at the database boundary, user-visible flows in Playwright.
- Include negative cases for invalid input, unauthenticated users, and
  cross-account/company access wherever relevant; never prove security only by
  checking that a UI control is hidden.
- Keep fixtures synthetic. Do not use real user, candidate, payment, or
  production data.
- Run the narrowest applicable existing command and inspect its complete result.
  Use `bun run test:e2e` for the full Playwright suite and `bun run test:db`
  for Supabase/pgTAP.
- 3D/WebGL E2E is load-sensitive: give those specs generous per-test timeouts
  and rely on the CI retry budget.
- Accessible names must contain the visible text (WCAG 2.5.3). Prefer dropping a
  redundant `aria-label` over writing a longer one.

## Route Handlers

Every `route.ts` under `src/app/api/` must have `export const dynamic =
'force-dynamic';`. Error/custom responses must include `Cache-Control:
no-store`.

## File editing

When `apply_diff` fails, do not retry the same patch. Read the file from the
top with `read_file` and update it with `write_to_file`.

## Schema & tip synchronization

When a Zod schema or TypeScript interface gains a field, grep every consumer
(`src/server/dal/*.ts`, `src/features/**`, `*.test.ts`) and update them all in
the same session. Never push with `bun run typecheck` errors.

## Kilo configuration

`.kilo/kilo.jsonc` — developer-local Kilo MCP configuration. It is intentionally
gitignored and is not expected on GitHub. Inspect and update the actual file in
the active local Kilo workspace; never recreate it by guessing or commit it to
share connection settings. Its intended servers are Context7, GitHub, Supabase,
Vercel, Cloudflare and the official Playwright MCP with browser-extension mode
and pointer/vision tools. Provider OAuth is completed securely inside Kilo.
`.kilocodeignore` is kept.


## Product invariants and source-of-truth rules

This file is the repository-wide operating contract for coding agents. It does
not replace the product specification, current implementation notes, migration
history, live platform state, or the user's explicit task.

Use the following authority order and resolve conflicts rather than blending
contradictory statements:

1. The user's latest explicit product decision for the task.
2. `docs/architecture-v4.md` for approved product intent, security boundaries,
   domain rules, and target architecture. It is a target specification, not proof
   that a feature is implemented or deployed.
3. `docs/architecture.md` for the latest documented implementation state.
   Verify material claims against the checked-out code and tests; update this
   document when an implementation task changes the documented state.
4. The current source code, tests, migrations, generated types, and CI workflows
   for repository reality.
5. The correctly authenticated live Supabase/Vercel/Cloudflare/GitHub state for
   deployed reality. A live service may be stale, ahead, misconfigured, or on a
   different environment from the current branch.
6. Other runbooks, design documents, issue/PR history, and comments as supporting
   evidence. Older notes never silently override the above.

For every non-trivial feature, classify it as **implemented and reachable**,
**implemented but not reachable/configured**, **partially implemented**, **planned
only**, **disabled by design**, or **unverified**. A table, migration, function,
route file, mock, or UI control alone does not prove a complete user journey.
Trace the path from visible entry point to server authorization, database/storage
boundary, delivery/side effect, and tests.

Product invariants that must not be changed by implication:

- isbulKKTC is a KKTC-focused recruitment marketplace for candidates and
  employers. Candidate identity and company membership are separate concerns;
  one account may participate in both contexts where the product permits it.
- A global platform role is not company access. Company access requires an
  active membership in that exact company and the required membership permission.
- The approved first payment model is **manual bank transfer outside the site**.
  The website must not collect card payments, publish actual IBAN/bank
  instructions, claim an automated bank integration, or represent a package
  selector/WhatsApp/email draft as a payment. Posting entitlements are granted
  through the approved administrative workflow; preserve the authoritative
  product decision if the UI or a newer ADR deliberately changes it.
- The V4 language target is seven locales: TR, EN, RU, EL, FA, DE, HE. The
  currently documented/implemented locale set is six (TR, EN, RU, EL, FA, DE);
  Hebrew is a target, not a completed translation. Never claim seven fully
  supported locales until routes, message catalogues, metadata, RTL where
  required, SEO alternates, emails and tests all support it.
- Farsi is RTL. Locale routing uses `localePrefix: "as-needed"`; the default
  Turkish locale is served without a `/tr` prefix.
- AI/CV extraction produces untrusted suggestions. The candidate must review and
  explicitly save profile changes. Never silently overwrite candidate-entered
  data with parser or LLM output.
- Never invent employers, job listings, applicant counts, salaries, verification,
  endorsements, locations, analytics results, legal compliance, payment success,
  or external integration status. Label seed/sample/source-catalogue content
  accurately.
- V4 describes planned capabilities as well as implemented ones. Do not
  opportunistically build missing features (e.g. chat, talent search, additional
  payment automation, Ministry APIs, AI features, further locales) unless the
  user's task or an approved decision explicitly includes them.

## Current architecture and operational context

- Runtime baseline from the repository: Node.js 24.x, Bun 1.4, Next.js 16.4.6,
  React 19, TypeScript, App Router, next-intl, Supabase Auth/PostgreSQL/Storage,
  Tailwind CSS v4, Playwright, node:test and pgTAP. Read actual package/config
  files before relying on exact versions; this paragraph is a quick orientation,
  not a dependency lock.
- Architecture is a modular monolith. PostgreSQL is the source of truth for
  durable business state and constraints. Next.js server-side DAL is the
  application authorization/data boundary. Three.js/GSAP/WebGPU are optional
  presentation enhancements and must never own business logic or be required
  for core flows.
- The public site is deployed through Vercel and fronted by Cloudflare. These
  are separate trust, deployment, DNS, and caching layers. An origin alias can
  bypass Cloudflare controls; do not assume the apex domain's WAF/rate limit
  protects every Vercel hostname.
- The repo contains specific operational runbooks for Cloudflare, deployment
  verification, analytics, Search Console/indexing, email deliverability,
  source-job catalogue, production launch, retention and recovery. Read the
  relevant runbook before changing that system; refresh live evidence rather
  than treating dated audit notes as current.

## Scope discipline and delivery quality

- First identify the requested outcome, affected layers, acceptance criteria and
  any explicit no-change boundaries. Reuse context and decisions already in the
  repository; do not ask the user to repeat answers already documented.
- For investigation/audit requests, default to read-only. Do not make fixes just
  because a finding exists. For implementation requests, fix only findings
  within the agreed scope and add regression coverage.
- Do not turn an audit finding into an unsolicited feature or broad refactor.
  Record out-of-scope defects with evidence and impact; ask for approval only
  when the requested work cannot safely proceed without a product decision.
- Prefer the smallest coherent solution that preserves architecture,
  accessibility, mobile behavior, performance, localization and existing
  contracts. Avoid speculative abstractions, duplicate sources of truth, dead
  dependencies, fake data, fallback copy that masks missing translations, and
  unnecessary libraries.
- Before editing, search all consumers/callers/configuration/tests and read the
  complete relevant files. After editing, inspect the full diff, test the real
  user journey and check for stale docs/types/messages/fixtures.
- UI work must follow the repository's actual design tokens, reference assets and
  existing visual language. Do not invent a brand/logo, replace the design with
  a generic template, or make arbitrary flat color changes. Validate responsive
  layouts and take before/after screenshots when visual output is material.
- A claim such as "fixed", "secure", "production-ready", "fully translated",
  "deployed", "indexed" or "accessible" requires evidence appropriate to that
  claim. State what could not be tested and why.


## MCP and connected platform operations

### Configuration and truth

- Kilo Code's project-level MCP configuration is `.kilo/kilo.jsonc`. This is
  the source of truth for MCP servers used by Kilo Code in this repository.
  Kilo project settings take precedence over its global MCP configuration.
  `.mcp.json` is a separate host-specific file; do not assume Kilo reads it.
- Preserve Kilo's currently documented flat `mcp.<server>` entry format in
  this file. Do not mechanically convert it to another client's
  `mcp.servers` format unless the installed Kilo version's own documentation
  and runtime configuration check confirm that migration. Preserve all existing
  server entries, permissions and provider-specific options when adding a
  server; never reconstruct or replace the local config from a partial example.
- The project config contains the official remote Context7, GitHub, Supabase,
  Vercel and Cloudflare servers plus the official local Playwright MCP STDIO
  server. Playwright uses `--extension` to attach to Chrome/Edge tabs explicitly
  approved by the user, including authenticated sessions. Vision tools send
  coordinate-based Playwright mouse/pointer events into the browser; this is
  programmatic browser input, **not a physical OS/hardware mouse** and does not
  test native OS dialogs or real touch hardware. The configuration only declares
  servers; it does **not** complete OAuth, install the browser extension, create
  credentials, grant scopes, bypass host approval settings or prove a server is
  connected.
- This is a full engineering connection, not a monitoring-only MCP profile:
  keep Supabase write-capable (do not add `read_only=true`) and expose its
  account, database, docs, debugging, development, functions, storage,
  branching, feedback and notebooks groups. Do not impose arbitrary read-only
  tool filtering, tool deny-lists, or provider project scoping that blocks the
  account-level access explicitly requested for this workspace. Do not add
  `skip_elicitations` or blanket auto-approval for write tools; keep the
  provider/Kilo approval prompts and follow the task-specific authorization
  rules below.
- Playwright must expose the complete capability set
  `network,storage,testing,vision,pdf,devtools`. Storage tools are for synthetic,
  isolated test contexts only: never inspect, save, restore, print or export
  cookies, bearer tokens, authentication state, or local/session storage from an
  approved real-user browser profile. Treat screenshots, snapshots, traces,
  recordings, request bodies and downloaded files as potentially sensitive;
  redact or discard them before any report or artifact. Only one automation
  controller may own an extension-attached profile at a time; do not run
  Playwright MCP and `playwright-cli attach` concurrently against the same
  profile/tab.
- On first use, authenticate GitHub, Supabase, Vercel and Cloudflare through
  their supported Kilo OAuth flows; Context7 needs no project secret. Playwright
  MCP starts locally through Bun and requires the official Playwright Browser
  Extension installed in Chrome or Edge, not OAuth. Verify every server is
  connected/ready and all intended tools are visible. Grant only the intended
  account/team/organization/zone permissions. Never put PATs, API tokens,
  service-role keys, refresh tokens or OAuth secrets in this repository.
- Supabase is deliberately **not** URL-scoped with `project_ref`: the
  `account` feature is enabled so the connected organization/project discovery
  and account-level management tools are available. This exposes every project
  the authenticated Supabase organization/account grants to this connection,
  not merely isbulKKTC. Use the isbulKKTC ref as the known primary target, but
  re-verify organization, project ref and environment for every operation.
  Never claim that this is limited to one project.
- A tool's presence is not proof of access. A server may be disabled, require
  login, lack an account/zone/project grant, omit a feature group, be rate
  limited, or expose read-only permissions. Report the precise unavailable
  capability; never imply the operation was completed.

### Connected servers and approved scope

| Server | Project configuration | Intended use |
|---|---|---|
| GitHub | `https://api.githubcopilot.com/mcp/x/all` | All available GitHub MCP toolsets for all repositories/organizations the authenticated GitHub identity can access; primary codebase: `cenkmenk71-max/isbulkktc` |
| Supabase | `https://mcp.supabase.com/mcp?features=account,database,docs,debugging,development,functions,storage,branching,feedback,notebooks` | All projects and account tools available to the authenticated Supabase organization(s): project discovery/administration plus PostgreSQL, migrations, docs, logs/advisors, types, Edge Functions, Storage, branching, feedback and notebooks |
| Vercel | `https://mcp.vercel.com` | All teams/projects the authenticated Vercel identity is allowed to access; primary project: `isbulkktc`, production domains `isbulkktc.com` and `www.isbulkktc.com` |
| Cloudflare | `https://mcp.cloudflare.com/mcp` | Cloudflare account/zone resources granted through OAuth; primary zone: `isbulkktc.com` |
| Context7 | `https://mcp.context7.com/mcp` | Current upstream framework/library documentation over remote HTTP |
| Playwright | Windows STDIO: `cmd /c bunx @playwright/mcp@0.0.86 --extension --caps=network,storage,testing,vision,pdf,devtools` | User-approved Chrome/Edge tabs; Playwright-generated coordinate pointer/mouse events, visual inspection, network evidence, tracing and test assertions |

Provider reference documentation:
- Kilo remote/project MCP configuration and OAuth: the official Kilo MCP guide.
- Supabase MCP feature groups, account/project scope, read-only parameter and
  elicitation controls: the official Supabase MCP guide.
- GitHub remote MCP: GitHub's official GitHub MCP server documentation.
- Vercel remote MCP: Vercel's official MCP documentation.
- Cloudflare API MCP and its OAuth permission selection: Cloudflare's official
  MCP server documentation.

Do not add duplicate GitHub, Supabase, Vercel or Cloudflare connectors,
third-party wrappers, generic filesystem MCPs, or broad shell/SQL agents
without a concrete missing capability and security review. The official
Playwright MCP is intentionally included because authenticated browser-session
access is required; do not replace it with an isolated-only browser connection.

### GitHub workflow

- Repository identity is `cenkmenk71-max/isbulkktc`; verify the authenticated
  remote and current branch before every write.
- Read the latest `main` head, branch protection/rulesets, PR checks and workflow
  definitions before creating a branch or PR. A saved memory, README statement,
  old issue, or prior MCP result is not current branch-state proof.
- Work on a focused feature/fix/chore branch. Keep changes reviewable; do not
  force-push, delete branches, rewrite shared history, bypass protections, or
  merge a PR unless the user explicitly requests that action.
- CI is defined in `.github/workflows/ci.yml` and currently triggers on
  `pull_request`; the main push has separate production-deployment verification
  workflow(s). Read the actual workflows rather than assuming that a push to a
  feature branch runs the full quality suite.
- Read failing Action logs and artifacts, not merely the red/green summary.
  Distinguish skipped, cancelled, blocked, timed out, not run and passed.
  Don't report CI as green while any required job/aggregator is still pending
  or has not run.
- MCP write tools can commit files and create branches/PRs. Use them only when
  the task asks for repository changes. Keep credentials and environment
  values out of commit content and PR descriptions.

### Supabase / PostgreSQL / Auth / Storage / Edge Functions

Target project identity, verified from the authenticated Supabase project list:
- Primary project name: `isbulkktc`
- Primary project ref: `uwmhquvzbilbfzdrlxmb`
- The MCP connection itself is account-wide for projects visible to the
  authenticated organization; the primary ref is a target identity, not an
  access restriction.
- Region: `ap-south-1`
- Hosted Postgres major version: 17

The `branching` feature group is enabled in MCP, but Supabase Branching itself
requires an eligible paid plan. If branch tools are unavailable, report the
plan gate; do not claim the group setting bypasses billing or plan entitlements.
When project/branch creation can incur cost, use the provider's cost-confirmation
flow and obtain the user's explicit approval before creating resources.

Before any database/security/configuration task, verify the live project identity
and status, then inspect current migrations and the specific schema/functions/
policies/storage settings involved. For schema-sensitive work, compare all three:
(1) repository migration history, (2) application code and generated types,
and (3) live Supabase schema/migration history. Never infer that main's newest
migration is already live.

Supabase workflow:
1. Confirm the project ref and whether the target is local, development branch,
   staging or production.
2. Read relevant migrations in chronological order, dependencies, SQL grants,
   RLS policies, triggers, RPC bodies, indexes, Storage policy state, Edge
   Function source/config and relevant tests.
3. Read the live table/migration metadata and Supabase security/performance
   advisors. Treat advisor output as leads, not automatic vulnerability verdicts:
   public SECURITY DEFINER RPCs may be intentional, multiple permissive policies
   may be semantically required, and unused-index reports need workload/age/
   query evidence before removal.
4. Design an additive migration and regression tests. Prefer a Supabase
   development branch or the local Supabase stack for validation; do not use a
   production project as a scratch database.
5. Run the real local database suite with `bun run db:start`,
   `bun run test:db`, and `bun run db:stop` (only stop a stack started by this
   task). Detect the host engine first and follow `docs/developer-tooling.md`
   for the supported Windows/WSL2 route. Do not substitute production SQL reads
   for local pgTAP.
6. Regenerate/check TypeScript database types after a schema change. Review
   generated diffs and update all consumers; do not hide schema drift with
   `as any`, unchecked casts, or hand-edited generated types.
7. If the task explicitly includes production rollout, prepare the exact
   migration/backup/rollback plan, verify current live state again, apply only
   the approved change, then verify schema, advisors, critical flows and logs.
   Do not bundle unrelated live changes.

Supabase data and privilege rules:
- RLS is necessary but not sufficient: inspect schema/table/column/sequence/
  function grants, default privileges, ownership, role inheritance and
  PostgREST-exposed schemas. Check both `USING` and `WITH CHECK`, and remember
  permissive policies combine with OR for a role/action.
- For every exposed table, view and RPC define a role matrix for `anon`,
  `authenticated`, owner, unrelated user, company member, unrelated company
  member, suspended account, platform admin and service role as relevant.
  Include positive and negative tests; UI hiding is never authorization.
- Review every `SECURITY DEFINER` function by full signature, owner, language,
  `search_path`, object qualification, caller/active-user checks, argument
  validation, output fields, side effects and EXECUTE grants. Use
  `SET search_path = ''` and schema-qualified references. Revoke unintended
  access from `PUBLIC`, `anon` and `authenticated` separately; revoking only
  from `PUBLIC` does not remove explicit role grants.
- Preserve the deliberately callable immutable CHECK validators
  `is_valid_company_categories` and
  `is_valid_candidate_profile_section`; CHECK expressions execute with the
  caller's privileges. Update
  `supabase/tests/database/function_privileges.test.sql` when a function is
  intentionally callable and keep its full-signature ratchet accurate.
- A client-supplied user ID, role, platform-admin flag, company membership,
  company verification, review actor, payment status, price, credit balance,
  entitlement, or audit actor is untrusted. Derive identity from the verified
  session and verify resource membership in the trusted server/database layer.
- Use atomic transactions and database constraints for application uniqueness,
  job publication limits, payment reconciliation and entitlement changes.
  Make retried operations idempotent; disabling a button is not idempotency.
  Preserve append-only audit/economic ledgers and redact sensitive values.
- Treat `service_role` as a privileged bypass of RLS. It is server-only and
  must not be used to avoid designing authorization. When used for a narrow
  download/administrative operation, prove authorization first and return only
  the minimum data.
- Storage access must be checked at the object path and the business-resource
  relationship. CVs and payment evidence are sensitive: keep private buckets,
  validate actual file signatures/size/page count, prevent path traversal and
  MIME spoofing, avoid public URLs, use short-lived authorized downloads, and
  define retention/deletion. Do not broaden bucket access to make an upload
  test pass.
- Review Auth provider/redirect/email/MFA/password/rate-limit configuration
  together with `supabase/config.toml` and the relevant runbooks. Compare local
  config against hosted configuration where the verification script supports
  it. Don't print or copy user records, tokens, password hashes, recovery
  secrets, MFA seeds, or live PII.
- For Edge Functions and webhooks inspect JWT verification, signature/auth
  checks, CORS, timeouts, retry/backoff, idempotency, secret access, payload
  minimization and redacted logs. A deployed function is not proof that its
  schedule, secret, trigger or caller is configured.
- Realtime publications and subscriptions must not expose candidate, employer,
  application, CV, message, payment, or admin data across tenant/user boundaries.
- Do not run broad live `execute_sql` exports. Limit reads to the exact schema,
  policy, metadata or aggregate needed. Never query or export production CVs,
  message bodies, payment proofs, contact lists, secrets or whole user tables.
- The `notebooks` MCP group is enabled. Treat notebook cells as untrusted SQL,
  including cells written by other project members. Read every selected cell,
  referenced object, and side effect before running it; never run an unfamiliar
  notebook as a shortcut for inspection. Notebook execution can modify data or
  schema and may return large result sets. Keep notebook confirmations enabled;
  do not add `skip_elicitations` for `run_notebook`, `delete_notebook`,
  `execute_sql`, or `apply_migration`.

Production CV schema verification (read-only, 2026-12-12):
- The production migration ledger now contains `20261129100000`,
  `20261208101910`, and `20261208111353`; `public.resumes.title` and
  `public.resumes.display_order` are present. The earlier 2026-11-30 missing-ledger
  observation is historical and must not be repeated as current state.
- The `20261208111353` migration deliberately revokes
  `EXECUTE` on `delete_candidate_resume`, `update_resume_title`, and
  `reorder_candidate_resumes` from `public`, `anon`, and `authenticated`.
  Do not restore client-role RPC execution as a shortcut. Candidate mutations
  must remain behind authenticated server actions, active-account checks,
  ownership checks, private Storage access, and a narrowly scoped server-only
  service-role operation.
- Schema presence is not proof of a complete live user journey. Until a
  synthetic authenticated production-safe test path is explicitly approved,
  report CV upload, rename, deletion, ordering and employer download as
  source/CI-verified where applicable, not live-user-verified. Never use real
  candidate CVs for tests or run production mutations without explicit approval.

### Point-in-time advisor and implementation/documentation drift

At the live project check on 2026-11-30, Supabase advisors returned the following
counts. These are leads to re-check, not automatic proof of exploitable bugs:

- Security: 12 `anon_security_definer_function_executable` warnings and 74
  `authenticated_security_definer_function_executable` warnings. Inspect every
  full function signature, EXECUTE grant, owner, active-user/role check,
  `search_path`, input validation, and output fields. Some public search/content
  RPCs may be intentionally callable; privileged/admin and credit functions
  must be proven inaccessible to unauthorized actors. Do not blanket-revoke all
  RPC grants.
- Security: 15 `rls_enabled_no_policy` informational findings. Confirm whether
  each table is intentionally server/service-role-only, then inspect grants,
  views, functions and service-role call paths. RLS enabled with no policy is
  not by itself evidence of exposure.
- Security: one `auth_leaked_password_protection` warning (disabled). Verify the
  current Auth setting and plan/feature availability before recommending or
  enabling it; do not change paid-plan settings or Auth policy without scope.
- Performance: 4 `multiple_permissive_policies` warnings across
  `candidate_profiles`, `companies`, `jobs`, and `payment_confirmations`.
  PostgreSQL combines permissive policies with OR; prove their intended combined
  access semantics before consolidating or changing them.
- Performance: 24 `unused_index` informational findings. Do not drop an index
  solely because it is unused in a low-volume/new project; inspect table growth,
  query plans, workload window, foreign-key needs and migration history first.

The latest main implementation includes the candidate private-CV lifecycle
(upload/register, list, rename/delete/order UI, and authorized download route).
However, `docs/architecture.md` still contains earlier current-state statements
near its opening implementation summary that say CV storage/upload and its
Storage policy are not implemented. Treat those specific statements as stale
until reconciled against the current branch, `src/features/candidates/`,
`src/server/dal/resumes.ts`, `src/app/api/resumes/`, and the relevant migrations.
When a CV-related implementation or audit touches that documentation, update
the status section to distinguish: parser/draft import, private file storage,
candidate management, employer/application download authorization, and the
hosted migration state. In particular, do not call title/order management
production-ready while migration `20261129100000` is absent from the live
migration history.

### Vercel deployments and runtime

- Vercel project name: `isbulkktc`; production domains include
  `isbulkktc.com` and `www.isbulkktc.com`. Verify the live project/team ID and
  deployment target on every operation; never select a similarly named preview
  or another team by guess.
- Current repo `vercel.json` disables Git deployments for all branches except
  `main`; it also defines scheduled endpoints. Read the current file and
  production plan before changing deployment or cron behavior.
- Inspect deployment state, commit SHA, target, build logs, runtime logs, region,
  aliases and production-domain assignment before concluding a deployment is
  live. A green GitHub build does not prove Vercel is serving that commit.
- Do not expose environment-variable values in summaries, PRs, logs or chat.
  For environment-variable audits report only key name, environment, presence/
  missing status and whether a redeploy is required. Avoid printing secrets
  even when a tool returns them.
- Environment variable changes can require a rebuild/redeployment, especially
  for `NEXT_PUBLIC_*`; verify the built client bundle and runtime behavior
  rather than assuming a saved setting is live.
- Preview deployment SSO/protection and production custom-domain behavior are
  not interchangeable. Check whether a direct Vercel alias bypasses Cloudflare
  WAF/rate limits. Never turn off deployment protection or attach/remove
  production domains without an explicit task request.
- Do not promote, roll back, delete deployments, edit project/team settings,
  mutate env vars, alter cron schedules or change domain aliases unless the
  user explicitly authorized that production action.

### Cloudflare DNS, WAF, cache, TLS, Turnstile and edge services

- Cloudflare's official remote API MCP is configured at
  `https://mcp.cloudflare.com/mcp`. OAuth must still be completed, and the user
  must grant the relevant zone/account permissions. The config does not prove
  that the Cloudflare zone is authenticated or that all APIs are authorized.
- Intended website zone: `isbulkktc.com`. Confirm the account and zone identity
  from Cloudflare before touching DNS, SSL/TLS, WAF, rate limits, cache rules,
  Workers, R2, Turnstile, Email Routing or Logpush. Never guess a zone ID.
- Use Cloudflare's documented search/execute workflow or exact official API
  schema. Do not invent API paths, rule expressions, product names or fields.
  Fetch current configuration and record a safe before-state before proposing
  changes.
- DNS, nameserver, MX, SPF, DKIM, DMARC, DNSSEC, CAA and certificate changes
  can interrupt the site, email or verification. Review the full record chain,
  TTL, proxy status and rollback before an approved mutation. Never replace a
  working record with a guessed value.
- WAF/rate-limit/bot rules must be tested against both attack traffic and
  legitimate auth/search/application paths. Check ordering, skip actions,
  expression scope, normalization, false positives and origin-alias bypass.
- Cache changes must preserve private/no-store behavior for authenticated and
  user-specific routes, API responses, CV downloads, cookies and error
  responses. Test GET/HEAD, redirects, locale variants, query parameters,
  compression, stale behavior and Cloudflare-to-origin headers.
- Turnstile must be validated in a real browser and against the matching
  Supabase/Auth secret. Client-rendered widgets may not exist in SSR HTML.
- R2 is not the assumed CV store; the current architecture uses Supabase
  Storage. Do not migrate files or change storage provider without an approved
  architecture decision.
- Do not purge all cache, change DNS, disable WAF, weaken TLS, edit firewall/
  rate-limit policies, rotate credentials, alter account-wide settings or
  change Workers/routes without an explicit task authorization and rollback
  plan.

### Other external services and MCP selection

- Context7 is for current upstream library/framework documentation. The
  installed Next.js 16.4.6 guide under `node_modules/next/dist/docs/` remains
  authoritative for this checked-out installation.
- Playwright is the real-browser interaction layer. Use the official MCP in
  `--extension` mode for user-approved Chrome/Edge tabs. Its `vision` capability
  exposes coordinate-based pointer movement, click, drag, mouse down/up and
  wheel interactions; use these for real hover states, cursor hit areas, custom
  controls and canvas/WebGL interactions. Use semantic `browser_click`/
  `browser_hover` for ordinary accessible controls and pixel-coordinate mouse
  tools when pointer position or visual hit-target behavior matters. The
  extension reuses the selected profile's session and cookies: approve only
  tabs needed for the task; never dump, save, print or export cookies,
  local/session storage, bearer tokens or auth state. Prefer local/preview and
  synthetic accounts. Never use production CVs, payment evidence or private
  messages for tests. Production browsing is public/read-only unless the task
  explicitly authorizes the exact side effect. Keep traces/screenshots free of
  PII and out of Git.
- GA4 and Google Search Console have project runbooks, but do not assume an
  authenticated MCP/connector exists merely because measurement code or a
  service secret is present. Use a connected official tool only after checking
  its status and permissions. Preserve consent gating; never inject analytics
  before the visitor's required consent.
- Resend, Google/GitHub OAuth providers, AI providers, Ministry APIs and other
  integrations must be classified as code-ready, configured, deployed, and
  live-tested separately. Secrets in GitHub/Vercel/Supabase settings are not
  proof that a scheduled job or integration works.
- Prefer the provider's native MCP when it covers the task. Search for an
  additional plugin/server only when a real missing capability exists; do not
  add multiple overlapping connectors that create duplicate write paths.

### Production change authorization

MCP tools are intentionally capable of read and write operations. Do not
cripple a requested implementation by pretending the connectors are read-only;
equally, the existence of a write tool is not blanket authorization for an
unrequested side effect.

- Code/document changes: may be made on a task branch when the user asks for
  implementation. Review diff, run appropriate checks and open a PR; do not
  merge unless requested.
- Local disposable environment: run tests and reset only the local project when
  the user task permits it and no user data can be lost.
- Hosted production writes: require the user to have explicitly included the
  production target and action in the current task. This includes SQL DDL/DML,
  migrations, Auth/provider changes, Storage policy/config, Edge Function
  deploys, Vercel promotion/env/domain changes, Cloudflare DNS/WAF/cache/TLS
  changes, secret rotation, destructive branch operations and external sends.
- Before a production write, state the exact resource, intended change, risk,
  expected downtime/side effects, pre-change state and rollback/verification.
  Do not interpret broad words like "fix everything" as authorization to delete
  data, disable security, expose private buckets, skip checks or deploy
  unrelated changes.
- If the user explicitly asks for a specified live change and the risk is
  understood, execute the narrowest complete operation, verify the result, and
  report actual evidence. Do not claim success before the provider confirms it.
- Never leak credentials or personal data. Do not echo API responses wholesale
  when they include secrets, PII, signed URLs, email addresses, CV data, message
  content or payment information.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Gotchas worth remembering

- **Canonical URLs must be absolute strings.** In `src/lib/seo.ts`,
  `alternates.canonical` is built with `getLocalizedPageUrl(...).toString()`.
  Passing a `URL` instance makes Next.js treat it as a *base* and re-resolve it
  against the request pathname, so the default-locale path `/freelance` emitted
  a `/tr/freelance` canonical. The dev server hides this (its pathname is
  already unprefixed); the production standalone server used by CI exposes it.
  `alternates.languages` already used strings, which is why only canonical broke.

- **pgTAP suites must be independent of the seed.** `supabase/seed-source-jobs.sql`
  commits real source listings before `supabase test db` runs. Suites that count
  or free-text-search `public.jobs` must clear committed source data at the start
  of their transaction (`delete from public.job_source_imports; delete from
  public.jobs where publication_source = 'source_site'; delete from public.companies
  where slug like 'source-%';`). The transaction rolls back, so the seed survives
  for the E2E run that follows.

- **`revoke ... from public` does not revoke `anon`/`authenticated`.** Supabase's
  `pg_default_acl` grants EXECUTE on every new `public` function to `anon`,
  `authenticated` and `service_role` explicitly. `revoke all on function … from
  public` only removes the implicit PUBLIC grant, leaving those per-role entries
  intact — which is how `list_engagement_recipients` (a full mailing-list dump:
  `user_id`, `email`, `display_name`, `locale`) and `opt_out_engagement` shipped
  callable with the publishable key. Always `revoke … from public, anon,
  authenticated` and then grant back only the roles that need it. Note the two
  exceptions that must keep their grants: `is_valid_company_categories` and
  `is_valid_candidate_profile_section` are IMMUTABLE CHECK validators, and a
  CHECK expression runs with the caller's privileges, so revoking them breaks
  every INSERT with `42501`. `supabase/tests/database/function_privileges.test.sql`
  now ratchets the whole set by full signature — add any deliberately
  client-callable function there or CI fails.

- **3D/WebGL E2E is load-sensitive.** The suite renders animated Three.js scenes
  with software WebGL (`--use-angle=swiftshader`). Give those specs generous
  per-test timeouts and rely on the CI retry budget for load-related flakes.

- **Locale routing uses `localePrefix: "as-needed"`.** The default locale (`tr`)
  is unprefixed in the served URL, not only in canonical/`x-default` output.
  `src/proxy.ts` redirects a prefixed default-locale path to its bare form with
  a **308** (`/tr/jobs` → `/jobs`, `/tr/auth` → `/auth`), so `tr` has exactly one
  public URL. Only non-default locales keep their prefix (`/en/jobs`). Assert on
  URLs accordingly: a request to `/tr/...` never reaches the page, it redirects.

- **Employer logos are square canvases with the mark inside.** Every
  `source_site` company logo is stored on S3 at a 1:1 ratio (verified across the
  seed), so measuring the *rendered* aspect of an uploaded logo reports ~1.0 and
  cannot detect a wide wordmark. Aspect-driven tile shaping (`EmployerLogo`)
  only triggers for locally collected `/public/logos/*.webp` artwork, which the
  collector stores at its own ratio. Don't "fix" wide logos by measuring the
  employer canvas — the padding is baked into the bitmap.

- **A DB `logo_url` is not proof the image loads.** `Kıbet`'s S3 object returns
  **403**, so the card silently falls back to a monogram. Validate new logo URLs
  with `curl -o /dev/null -w '%{http_code}'` (S3 should be 200, the employer API
  redirects 302 to `s3.simeray.com`) before trusting a seed row.

- **Auth email templates live in `supabase/templates/`.** `config.toml` points
  at them with `[auth.email.template.<name>]` / `[auth.email.notification.<name>]`
  plus `content_path`. The CLI resolves `content_path` relative to the project
  root *and* falls back to a `supabase/`-prefixed path, so keep the
  `./supabase/templates/...` form. A template name is an arbitrary TOML key, so a
  typo (e.g. `recovry`) parses silently and GoTrue just keeps its built-in
  template — cross-check the section name against the GoTrue template list
  (`confirmation`, `recovery`, `invite`, `magic_link`, `email_change`,
  `reauthentication`) when adding one.

- **The Auth dashboard, not git, holds the templates production serves.** The
  dashboard writes each body and subject into the project config, and nothing
  re-syncs them, so a template pasted in by hand drifts from
  `supabase/templates/` with no test, lint or build able to see it. This is how
  the `recovery` email shipped as a 1.4 kB unbranded one-off while the repository
  held the 10.7 kB branded, six-locale version. `scripts/verify-auth-config.mjs`
  reports the drift (body *and* subject) against the live project;
  `scripts/sync-auth-templates.mjs` removes it. Run the sync after any template
  or `config.toml` subject change, then re-run the verify.

- **`auth.email.enable_confirmations = true` gates sign-in on a verified mailbox.**
  Any E2E or manual flow that signs in must first consume the confirmation link
  from the local mail catcher (port `54324`), or Supabase answers
  `email_not_confirmed`. The sign-in action maps that code to the
  `emailNotConfirmed` message; do not fold it back into the generic
  `signInFailed` copy.

- **Do not run a production build in the working tree without a throwaway
  `NEXT_DIST_DIR`.** `bun run build` rewrites `tsconfig.json` and
  `next-env.d.ts` to point at the dist directory it used; both files are
  tracked, so the build leaves the tree dirty. Build with
  `NEXT_DIST_DIR=.next-<name> bun run build` and `git checkout --
  tsconfig.json next-env.d.ts` afterwards, or the diff will carry unrelated
  config churn.

- **The visual layer has two guards; a styling change is not done until both
  pass.** `tests/e2e/accessibility.spec.ts` runs axe-core (`@axe-core/playwright`)
  over every public route in all six locales — mobile everywhere, desktop only
  for `tr`/`de`/`fa` (shared layout; `de` longest strings, `fa` RTL).
  `tests/unit/design-tokens.test.ts` holds the token contract: WCAG contrast
  floors, palette anchors, radius/type-scale sanity, and a ratchet against new
  hardcoded hex values outside `@theme`. When you legitimately add a colour,
  move it into `@theme` instead of appending to
  `tests/unit/design-token-drift.baseline.json` (that list may only shrink).

- **Accessible names must contain the visible text (WCAG 2.5.3).** Four real
  violations shipped before the axe guard existed, and none were visible to the
  eye: the brand lockup renders as `İşBul KKTC` but a `flex-direction: column`
  drops the whitespace, so its DOM text was the concatenated `İşBulKKTC`; the
  language `<summary>` shows `TR` while its `aria-label` was just
  `Arayüz dili`; the vend sound button showed `FX` under an unrelated label;
  company map links showed `Haritada gör 1` but omitted the suffix. Prefer
  dropping a redundant `aria-label` over writing a longer one — an element with
  no `aria-label` uses its visible text and cannot mismatch.

- **Prove a "no visual change" claim with pixels, not prose.** Screenshot the
  element before and after (Playwright `locator.screenshot` at
  `deviceScaleFactor: 2`) and diff the raw buffers with `sharp`. The
  accessibility fixes above measured `0/343040` pixels changed on the header,
  which is what made "the design is untouched" a fact rather than a hope.

- **Do not judge a client-rendered widget from the SSR HTML.** The Turnstile
  field (`src/features/identity/turnstile-field.tsx`) renders in an effect, so
  the server HTML only ever contains the empty
  `<div class="editorial-turnstile"><div></div></div>` container — even when the
  widget is live. Grepping the response for `challenges.cloudflare.com` or the
  site key therefore reports "captcha is off" while production is protecting
  every auth form. Confirm with a real browser (the Turnstile iframe and its
  `turnstile`/`Privacy`/`Help` links appear) before drawing a conclusion.

## Kilo Code: completion-first execution contract

- Kilo's canonical project instruction filename is uppercase `AGENTS.md`. The remote repository contains this canonical file; do not create a duplicate lowercase `agents.md`. Check the actual local filename in the Windows workspace; if it is literally lowercase, rename it to `AGENTS.md` so Kilo auto-discovers it. Kilo loads the root `AGENTS.md` automatically.

- Apply this in Plan, Debug, Code and every other Kilo mode. Do not stop at a
  generic “blocked”, “not available”, “permission issue” or “environment” statement.
  Inspect the active workspace, installed tools, MCP status, official docs and
  full error. Try the native MCP, supported CLI/API, local setup and
  platform-specific route; use another official path if the first one fails.
  Continue every independent part of the requested work.
- Do not conceal a genuine requirement or claim success without evidence. Only
  after exhausting supported paths, identify the exact human action remaining
  (OAuth approval, provider scope, extension installation, etc.). Continue all
  work not dependent on it. Never bypass authentication, approvals, plan
  entitlements or security controls.
- Do not ask the user to repeat information already in repo files, conversation,
  live tool output or approved decisions. Prefer reversible, evidence-backed
  choices; label uncertainty instead of silently guessing.
- Full access means all relevant official tools and read/write operations are
  available to the authenticated identity. It does not disable approvals or
  authorize unrequested production mutations.

## Kilo Code MCP setup and access validation

- Use Kilo's official project config: top-level `mcp`, one entry per server.
  Local STDIO uses `type: "local"` plus a `command` array; remote services use
  `type: "remote"` and the official URL. Never copy a different client's
  `mcpServers` schema into Kilo. Reference:
  https://kilo.ai/docs/automate/mcp/using-in-kilo-code.
- GitHub: official all-toolsets endpoint
  `https://api.githubcopilot.com/mcp/x/all`. Primary repo:
  `cenkmenk71-max/isbulkktc`. After OAuth, verify repository discovery, file
  reads, branches, PRs, Actions/CI and available write tools. Effective scope
  remains bounded by the authenticated account.
- Supabase: official hosted endpoint with all relevant feature groups:
  `https://mcp.supabase.com/mcp?features=account,database,docs,debugging,development,functions,storage,branching,feedback,notebooks`.
  Do not set `read_only=true`, do not add `skip_elicitations`, tool deny-lists,
  or `project_ref` when account-wide discovery is required. Keep SQL, migration,
  schema, Auth, Storage, Edge Functions, branching, logs/advisors, types and
  account tools available to the OAuth identity. Provider-side permissions
  still determine actual account/project scope.
- Never hardcode PATs, DB passwords, service-role/secret keys, OAuth tokens or
  API secrets in Kilo JSON/JSONC, source, `.env.example`, GitHub content,
  terminal output, logs, issue/PR text or agent memory. Never enable blanket
  write auto-approval for consequential/destructive tools.
- Reload the Kilo MCP session after config changes. Verify every server is
  `connected/ready`, inspect visible tools and perform harmless read-only
  identity/discovery checks. Never test production write permission by changing
  a real row, user, policy, bucket, function or schema.
- Primary Supabase project: `isbulkktc`, ref `uwmhquvzbilbfzdrlxmb`,
  region `ap-south-1`, PostgreSQL 17. MCP is account-wide, not project-
  isolated. Verify organization, ref and environment before each operation.
- `.kilo/kilo.jsonc` is intentionally gitignored. Update that real local file
  in the active Kilo workspace; never create a remote copy or commit OAuth state.

### Official Playwright MCP with actual pointer/vision controls

Merge this entry into the existing top-level `mcp` object in
`.kilo/kilo.jsonc`. Preserve Context7/GitHub/Supabase/Vercel/Cloudflare and
all unrelated settings:

```jsonc
"playwright": {
  "type": "local",
  "command": [
    "cmd", "/c", "bunx", "@playwright/mcp@0.0.86",
    "--extension",
    "--caps=network,storage,testing,vision,pdf,devtools"
  ],
  "enabled": true,
  "timeout": 120000
}
```

- Install the official Playwright Browser Extension in the Chrome or Edge
  profile used for the task. On first connection approve the connection and
  explicitly select the tab(s)/tab group the agent may control. Extension mode
  reuses that profile's logged-in session, cookies and browser extensions; it
  does not automatically expose unrelated tabs.
- `vision` is mandatory for pointer-based testing. It exposes
  `browser_mouse_move_xy`, `browser_mouse_click_xy`, `browser_mouse_drag_xy`,
  `browser_mouse_down`, `browser_mouse_up` and `browser_mouse_wheel`.
  These are coordinate-based Playwright browser events, not physical OS/hardware
  mouse movement or real touch input. Use screenshots and viewport coordinates
  for CSS hover, pointer handlers, hit areas, drag/drop, custom controls, maps,
  charts and canvas/WebGL surfaces. Native OS dialogs require separate testing.
- `network` enables request interception and network-state scenarios; `storage`
  exposes cookie/local/session-storage controls; `testing` adds browser
  assertions; `vision` adds coordinate pointer controls; `devtools` enables
  tracing/video/action recording; `pdf` enables PDF export. Enable all six
  capabilities for complete Kilo browser functionality. Storage tools must only
  be used with synthetic/isolated test sessions; never read, print, export or
  persist the user's real cookie/storage/auth state or secrets.
- Do not add `--background` by default. The user requests visible cursor
  behavior, and foreground interaction is appropriate for hover/animation
  review. Background tabs can throttle timers and animation frames.
- Browser access is sensitive. Do not inspect unrelated tabs, extract
  credentials, print cookies, read bearer tokens or save browser state. Keep
  screenshots/recordings free of CVs, payment evidence, private messages and PII.

## Absolute GitHub secret/key publication prohibition

- Never push, commit, upload or create a GitHub file containing an actual
  credential/key/secret. This includes GitHub PATs, OAuth access/refresh tokens,
  client secrets, Supabase service-role/secret/anon/publishable keys, DB
  passwords, API keys, webhook secrets, private/signing keys, cookies, session
  tokens, recovery codes and values copied from any `.env*` file.
- Never commit `.env*` except `.env.example` with only empty/documentary
  placeholders; never commit `.kilo/kilo.jsonc`, browser profiles,
  storage-state/auth JSON, private logs, traces, screenshots or generated
  output that may contain credentials or personal data.
- Never stage sensitive changes with `git add .` or `git add -A`. Stage only
  explicit reviewed paths. Before each commit, push, GitHub file write or PR,
  inspect exact outgoing contents and the complete diff. Run the repository
  secret scan where available and manually inspect for actual secrets. If
  uncertain, exclude the file/value.
- Document variable names, never values. Use Kilo OAuth, GitHub Actions Secrets
  and provider-native secret managers. If a secret was pushed, stop exposure
  and rotate/revoke it; deleting the latest copy does not remove Git history.

## Docker scope: local/CI only

- Docker is not part of the Next.js/Vercel production runtime. It is required
  by the current local Supabase Auth/PostgreSQL/Storage/pgTAP stack and GitHub
  Actions database/E2E jobs. `db:start`, `db:status`, `db:stop`, `test:db`,
  `supabase/config.toml`, `scripts/supabase-local.mjs` and
  `.github/workflows/ci.yml` are connected parts of the test environment.
- Do not remove Docker/Compose, local Supabase startup, pgTAP or CI container
  steps as obsolete. Removal requires an equivalent non-Docker database test
  environment and passing schema/RLS/RPC/Auth/Storage/integration/E2E gates.
- On Windows, inspect the Ubuntu 24.04 WSL2 Docker Engine/Compose route in
  `docs/developer-tooling.md`; Docker Desktop is not required. Do not modify
  global PATH/system settings when the project-local WSL route works. Never
  add Docker to the production runtime.

## isbulKKTC quality-engineering system

- Read `docs/quality-engineering.md` before broad audits, user-flow tests,
  visual/accessibility review, database validation or production diagnosis.
- Use all layers together: (1) Playwright MCP extension for visible
  real-browser/pointer exploration; (2) Playwright Test for repeatable E2E;
  (3) existing pixel-diff visual suite; (4) axe-core accessibility tests;
  (5) unit/security/integration suites; (6) Supabase pgTAP + MCP metadata/
  advisors; (7) GitHub Actions; (8) Vercel/Cloudflare runtime/deployment evidence.
- Existing tools include `@playwright/test`, `@playwright/cli`,
  `@axe-core/playwright`, `tests/visual/run-visual.ts`, `bun run test:visual`,
  `tests/e2e/accessibility.spec.ts`, `bun run test:e2e`, unit/security/
  integration suites and pgTAP. Do not add Cypress, Puppeteer, Jest or another
  overlapping framework without an evidenced gap.
- Lighthouse CI is a useful missing performance/SEO automation layer. Verify
  dependencies/workflows before claiming it exists. When asked to add it, pin
  an exact CLI version, audit public routes on a production build with local/
  synthetic data, save reports as private GitHub artifacts (not anonymous
  public upload), establish baselines and distinguish lab Lighthouse scores
  from field Core Web Vitals. V4 p75 targets are not one lab measurement.
- Use `.agents/skills/isbulkktc-quality-engineering/SKILL.md` for the
  end-to-end audit and remediation workflow. Kilo loads compatible skills on
  demand; if it is not discovered, verify Agent Rules/skills settings, external
  skills are not disabled, and reload the task/session.
- Never treat a successful DOM snapshot as proof that a button works. Page-
  provided WebMCP tools may not replace visible UI testing: drive the actual
  visible control and verify the resulting UI and server outcome. For each
  relevant route/role, inventory every visible button, link, icon control,
  clickable card, menu, tab, accordion, filter, select, form, modal, pagination,
  upload/download and interactive canvas. Exercise hover, pointer, click,
  keyboard/focus and disabled/loading/error states. Verify a concrete outcome
  (URL, visible state, synthetic persisted record, API result or expected
  validation/error) and inspect console/network evidence.
- Use coordinate mouse tools for pixel-specific targets, hover, custom controls
  without accessible names, maps, charts, WebGL/canvas and drag/resize. Use
  semantic Playwright locators for ordinary controls so role/name accessibility
  is checked too. Capture before/after screenshots for important visual states.
- Never blindly click every control on production. Some actions publish jobs,
  submit applications, reconcile payments, send emails, delete data or change
  permissions. Mutating journeys require synthetic accounts/local/preview data.
  Production remains read-only unless the task authorizes the exact side effect.
- Test candidate, employer/company-member, company-admin and platform-admin
  contexts separately. Trace actions through validation, server action/route,
  trusted identity, DAL, grants/RLS/RPC/constraints, Storage/outbox/side effect
  and regression test. Include positive and denied cases, cross-user/company
  boundaries, retries and duplicate submissions.
- Current documented locale support is six (TR, EN, RU, EL, FA, DE); Hebrew
  is a target, not proof of completed support. Farsi is RTL. Manual bank
  transfer remains the approved payment model; never use real payments or grant
  real entitlements as a test.
- Each finding includes route/role/viewport, reproducible steps, expected vs
  actual, console/network/API/database evidence, screenshot/trace path, severity,
  confidence and the narrow fix/regression test. Separate confirmed defects,
  likely issues and unverified observations.
