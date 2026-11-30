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
- `bun run test:db` (pgTAP; needs Docker/local Supabase stack; not available in this environment — schema validated against live project `uwmhquvzbilbfzdrlxmb` via MCP read-only access instead)
- `bun run build`
- `bun run test:e2e` (local development-server mode; see above)


`test:db` and `test:e2e` require infrastructure; report when unavailable. Never
mark skipped, emulated, or unavailable-infrastructure tests as passing. In this
environment `test:db` was replaced by read-only SQL verification against the
live Supabase project (`uwmhquvzbilbfzdrlxmb`).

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
- Run `bun run test:db` against the real local Supabase stack when Docker is
  available. In this environment Docker is not installed, so pgTAP was not run
  locally; schema changes were instead verified against the live Supabase
  project (`uwmhquvzbilbfzdrlxmb`) via read-only MCP SQL queries.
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

`.kilo/kilo.jsonc` — repository-local Kilo MCP configuration (remote Context7,
Windows-local Playwright, GitHub, account-wide Supabase, Vercel and Cloudflare);
`snapshots` remains false. Do not confuse repository-local configuration scope
with provider-side project/account access scope.
OAuth must be completed by the developer in Kilo. `.kilocodeignore` is kept.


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
  and runtime configuration check confirm that migration. The current config
  uses the plural `snapshots` property.
- The project config contains the remote Context7 server, a Windows-local
  Playwright STDIO server, and remote GitHub, Supabase, Vercel and Cloudflare
  servers. Their endpoints are official provider endpoints. The configuration only declares servers;
  it does **not** complete OAuth, create credentials, grant scopes, bypass host
  approval settings, or prove a server is connected.
- This is a full engineering connection, not a monitoring-only MCP profile:
  keep Supabase write-capable (do not add `read_only=true`) and expose its
  account, database, docs, debugging, development, functions, storage,
  branching, feedback and notebooks groups. Do not impose arbitrary read-only
  tool filtering, tool deny-lists, or provider project scoping that blocks the
  account-level access explicitly requested for this workspace. Do not add
  `skip_elicitations` or blanket auto-approval for write tools; keep the
  provider/Kilo approval prompts and follow the task-specific authorization
  rules below.
- On first use, authenticate the remote GitHub, Supabase, Vercel and
  Cloudflare servers through their supported Kilo OAuth flows; Context7 uses
  its remote endpoint without a project secret, and local Playwright starts as
  a child process without OAuth. In Kilo, verify each server is connected and
  the expected tools are listed. If a provider requests extra scope, grant only
  the account/team/organization/zone access intended by the user. Never put
  personal access tokens, API tokens, service-role keys, refresh tokens or
  OAuth secrets in this repository.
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
| Playwright | Windows STDIO: `cmd /c bunx @playwright/mcp@0.0.86` | Real browser verification, interaction, accessibility and visual evidence |

Provider reference documentation:
- Kilo remote/project MCP configuration and OAuth: the official Kilo MCP guide.
- Supabase MCP feature groups, account/project scope, read-only parameter and
  elicitation controls: the official Supabase MCP guide.
- GitHub remote MCP: GitHub's official GitHub MCP server documentation.
- Vercel remote MCP: Vercel's official MCP documentation.
- Cloudflare API MCP and its OAuth permission selection: Cloudflare's official
  MCP server documentation.

Do not add duplicate provider MCPs, third-party wrappers, generic filesystem
MCPs, or broad shell/SQL agents without a concrete missing capability and a
security review. Prefer the official provider MCP already declared here.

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
   `bun run test:db`, and `bun run db:stop` where Docker is available. In this
   environment Docker is not installed, so pgTAP was not run locally; migration
   changes were instead verified against the live Supabase project
   (`uwmhquvzbilbfzdrlxmb`) via read-only MCP SQL queries.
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

Known database drift at the inspected main revision (2026-11-30):
- Repository main contains
  `supabase/migrations/20261129100000_v4_resume_title_and_order.sql`, but the
  live project's migration list did not yet contain version `20261129100000`.
  The migration adds resume title/order fields and RPCs used by the latest CV
  management code. Treat rename/reorder behavior as not production-verified
  until the live migration and columns/functions are confirmed. Do not apply this
  migration automatically; review the SQL, live deployment target, backup and
  production rollout approval first. Remove/update this note when the observed
  drift is resolved and reverified.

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
- Playwright is for real browser behavior. Use actual pages and signed-in test
  accounts only; do not use production candidate/employer accounts or harvest
  browser storage state. Keep Playwright auth state and traces out of Git.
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

This version has breaking changes — APIs, conventions, and file structure may all
differ from your training data. Read the relevant guide in
`node_modules/next/dist/docs/` (resolved from this file's directory; in
monorepos the `next` package may not be visible from the repo root) before
writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at
`node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a
diff only re-creates the uncommitted change; committing it with your work keeps
the tree clean.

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