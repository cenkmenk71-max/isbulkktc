# /full-quality-cycle

Run the complete, evidence-driven QA Engineering & Remediation cycle for isbulkKKTC.

This command orchestrates Gates 0–14 of the QA specification: baseline, preflight, coverage
inventory, real-browser journeys, specialist checks, remediation loop, regression verification,
and final reporting. It does NOT push or deploy.

Usage: invoke `/full-quality-cycle` from Kilo's command picker. It is execution-capable (Code agent
mode), not Plan-only.

## Gate 0 — Protect and baseline the repository
1. Record `git status --short --branch`, HEAD commit, branch, remotes.
2. Identify pre-existing user changes / untracked files. Preserve them.
3. Confirm package manager is `bun` and lockfile is `bun.lock`; do not switch managers.
4. Record pre-change test baseline using actual project commands (lint, typecheck, test:unit,
   test:security, test:integration).
5. Reuse prior audit evidence under `artifacts/audits/` without counting stale evidence as current.

Stop/approval gate: if the working tree has unexpected modifications beyond `artifacts/`,
report and ask before proceeding.

## Gate 1 — Tool and environment preflight
Verify each required tool with a REAL invocation (not just `--version`):
- Bun/Node, Playwright Test CLI + installed browsers (Chromium; Firefox/WebKit where supported).
- Kilo native Browser Automation: confirm a real browser action succeeds.
- Supabase MCP (read-only metadata), GitHub MCP (read-only repo/commit/CI), Vercel MCP if configured.
- Lighthouse CLI/Chrome binary (one-page run).
- Semgrep and Trivy (repository scan).
- Docker/WSL2 for local Supabase + pgTAP (record BLOCKED if absent — do not restart machine or
  change security settings silently).

Write `qa/tool-inventory.json` with: tool, configured, executable, real invocation, target, exit
status, artifact, result (PASS/PARTIAL/FAIL/NOT_CONFIGURED/BLOCKED), blocker.

Stop/approval gate: if Docker/WSL2 or admin rights are missing (required for pgTAP), record the
blocker and continue with independent tests; ask the user only for actions that cannot be done
automatically.

## Gate 2 — Establish the safe test environment
- Start the local dev server (`bun run dev`) on port 3000 for browser tests.
- For Lighthouse: build production output (`bun run build`) and run standalone server on a free
  port; restore `tsconfig.json`/`next-env.d.ts` after build.
- Do NOT run migrations, writes, or pgTAP against production Supabase.
- Do NOT create real test payments/messages; use fixtures/mocks.
- Confirm `.env.local` is gitignored and never committed; redact secrets from all evidence.

## Gate 3 — Build the true coverage inventory
Discover scope from: source routes, navigation links, sitemap, browser exploration, role-protected
pages, forms/API routes, Supabase tables/buckets, locale config.
Write `qa/config/coverage-matrix.json` with one row per meaningful test unit:
feature_id, route/template, component/control, actor/role, preconditions/fixture, locale,
viewport/browser, behavior/state, test method, status, evidence ID/path, issue IDs,
last tested commit, timestamp.

## Gate 4 — Exploratory browser audit (real user behavior)
Use Kilo native Browser Automation (Playwright-based):
- Open the actual application in a real browser as visitor, candidate, employer.
- Inventory and click every user-visible interactive control on each route.
- Test valid/invalid/missing/boundary input on forms; observe loading/success/error/disabled states.
- Test keyboard (Tab/Shift+Tab/Enter/Space/Escape), hover, scroll, back/forward.
- Capture screenshots per route/role/locale/viewport; inspect console errors, failed requests,
  redirects, status codes.
- Test session expiry, unauthorized access, role changes safely (no production data mutation).

## Gate 5 — Critical end-to-end journeys
Before testing a journey, classify the feature against `docs/architecture-v4.md` and
`docs/architecture.md`. Test only implemented, reachable flows; record planned or
disabled capabilities as such instead of treating them as working product behavior.
Execute visitor/candidate/employer journeys:
- Visitor: homepage, nav, footer, language switch, job search/filters/detail, registration/login
  entry, forgot-password, contact.
- Candidate: sign-up/login/session/logout, email verification/resend, password reset, profile
  create/edit, CV upload/view/delete (isolated storage), job apply, application history.
- Employer: sign-up/login/session/logout, company profile, create/edit/publish/unpublish job,
  application review, package status (no financial transfer). Test candidate search/detail only
  if the implementation status document confirms the feature is reachable.
- Negative: unauthenticated to protected, cross-user/cross-employer access, manipulated IDs,
  expired/malformed sessions.

Mark flows BLOCKED (not PASS) if credentials/provider config are unavailable.

## Gate 6 — Browser, viewport, visual and localization matrix
- Chromium for full critical E2E suite; Firefox/WebKit smoke where supported.
- Viewports: compact mobile, large mobile, tablet, desktop (at least one narrow, one large).
- Visual review vs. actual design documents/tokens; visual regression before/after screenshots.
- All configured locales (discover from source; do not hardcode); deep-check RTL (fa/he):
  dir, alignment, icon direction, breadcrumbs, menus, forms, tables, modals, responsive.

## Gate 7 — Accessibility
- Run @axe-core/playwright on representative public/candidate/employer pages.
- Keyboard-only journeys for key tasks; check focus order/visibility, labels, contrast, alt text,
  semantic structure.
- Record axe rule ID, impact, element, route, screenshot.
- Note: automated a11y does NOT certify WCAG conformance; manual checks required.

## Gate 8 — API, server actions, third-party integrations
- Inventory API routes/server actions/Edge Functions/webhooks; document auth, input schema,
  response contract, success/auth/forbidden/not-found/duplicate/rate-limit behavior, side effects,
  idempotency.
- Direct HTTP/API tests against local/isolated infrastructure; verify browser and API results agree.
- External OAuth/email/storage/analytics/payment with sandbox/test credentials or mocks.

## Gate 9 — Database, Supabase, RLS and Storage
- Local writable test DB only (Docker/WSL2 required — BLOCKED if absent).
- Apply migrations + safe test seeds to local only; run pgTAP.
- Exercise tables/policies for anon, candidate A/B, employer A/B, admin.
- Verify USING/WITH CHECK, grants, triggers, constraints, FK, unique rules, indexes, Storage
  ownership; one user cannot read/mutate another's private data.
- Live project: read-only metadata inspection only; never write/pgTAP/migration against production.

## Gate 10 — Security
- Semgrep scan (repository-appropriate rulesets; capture ruleset/version + SARIF/JSON; triage in
  code context).
- Trivy filesystem/lockfile/config scan (vulns, misconfig, secrets, licenses; redact secrets).
- GitHub security posture: CodeQL, Dependabot, secret scanning, branch protection (read-only;
  do not change settings).
- OWASP ZAP baseline/passive on local; active scan ONLY on isolated disposable target.
- Manual: authz, IDOR, privilege escalation, RLS bypass, XSS, CSRF, SQLi, input validation,
  open redirects, session/cookie flags, file uploads, secret exposure, error leakage, webhook
  verification, security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy,
  Permissions-Policy, CORS, cache-control, Secure/HttpOnly/SameSite).

## Gate 11 — Performance, load and resilience
- Lighthouse CI on production build: homepage + representative candidate/employer/content routes.
- Record device profile, browser, throttling, URL, commit, run count, metric spread (LCP, CLS,
  FCP, TTFB, INP lab where available). Do NOT fabricate field INP.
- k6 only on local/isolated staging with explicit thresholds; never production.

## Gate 12 — SEO, HTML and route integrity
- Crawl route inventory: broken links, 404/5xx, redirect loops, orphan routes.
- title, description, canonical, robots, sitemap, hreflang, Open Graph, locale alternates.
- heading hierarchy, semantic HTML, image alt text, structured data.
- W3C Nu HTML Checker on representative output (never private/auth pages).

## Gate 13 — Product logic and UX
- Heuristic walkthrough as real candidate/employer: task completion, labels/statuses/empty/error
  states, mobile task parity, package/IBAN status vs. product decision (no real transfer).
- Label heuristic review vs. real-user research; do not claim research with real users.

## Gate 14 — Reports and final quality gate
Write dated/commit-specific run directory under `qa/reports/` (never overwrite previous runs):
00-executive-summary, 01-tool-environment-preflight, 02-route-feature-coverage,
03-role-journey-coverage, 04-functional-e2e, 05-visual-ui-ux, 06-accessibility-localization,
07-api-database-rls-storage, 08-security, 09-performance-load-resilience, 10-seo-html,
11-product-logic, 12-remediation-log, 13-regression-final-verification,
14-blocked-not-run-risks, findings.json, test-results.json, coverage-matrix.json,
tool-inventory.json.
Redact credentials/tokens/CV/personal data from all evidence before retaining.

Final overall state: COMPLETE_WITH_OPEN_ISSUES / PARTIAL / BLOCKED (never claim zero defects).

## Remediation loop (for confirmed safe defects)
For each confirmed issue: reproduce → capture pre-fix evidence → trace root cause → one fix owner +
bounded change set → smallest correct change → targeted checks → exact browser journey → post-fix
evidence → regression checks → independent reviewer inspection → update ledger.
Allowed statuses: CONFIRMED_FIXED, IDENTIFIED_NOT_FIXED, BLOCKED, NOT_VERIFIED, FALSE_POSITIVE.
Never label fixed merely because code was edited or a unit test passed.

## Git / delivery
- Never force push, never bypass branch protection, never deploy as part of this task.
- Push only to confirmed intended remote/branch after verification gate passes and destination
  confirmed.
- Before any commit: inspect git diff, git status, git diff --check, lockfile changes, secret scan.
