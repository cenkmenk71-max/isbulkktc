---
name: isbulkktc-quality-engineering
description: Use for full or focused isbulKKTC quality audits, real-browser functional testing, mouse/pointer and hover verification, responsive/visual/accessibility checks, role-based end-to-end flows, SEO/performance checks, Supabase/RLS/security validation, regression diagnosis, and evidence-based bug remediation.
---

# isbulKKTC quality engineering

This skill orchestrates the project's quality process. Root `AGENTS.md` remains
the operating contract; this skill and `docs/quality-engineering.md` supply the
test workflow. Do not treat a checklist, source scan, screenshot or successful
HTTP status as proof that a complete user journey works.

## Mandatory preflight

1. Read `docs/quality-engineering.md`, `docs/architecture-v4.md` and
   `docs/architecture.md`. V4 is product/security intent; architecture.md and
   the current code/tests/migrations describe implementation status. Resolve
   conflicts using the authority order in root `AGENTS.md`.
2. Establish the exact branch/commit, environment, current CI state, requested
   scope, affected routes/locales/roles/viewports, acceptance criteria, and
   production no-change boundary.
3. Verify MCP servers/tools are actually connected and authorized. A config
   snippet, tool name or previous session is not connection evidence.
4. Inventory every in-scope route and every visible, conditional, hover-only,
   keyboard-only and responsive control before execution. Build a coverage
   ledger with route, locale, role, viewport, state, control, expected outcome,
   method, evidence and result.
5. Use synthetic accounts and fixtures for any mutation. Public production
   browsing is read-only. Never create a live application, job, payment,
   entitlement, message, invite, email or other production side effect.

## Browser interaction rules

- For the user's approved Chrome/Edge tab, use the official Playwright MCP
  Browser Extension. Use semantic role/name locators for accessible controls;
  use vision and coordinate pointer tools for hover-only targets, canvas/WebGL,
  maps, hit-area checks and elements missing from the accessibility tree.
- The vision mouse tools generate Playwright browser-level mouse/pointer events.
  They can trigger CSS hover and page event handlers, but they do not move a
  physical OS/hardware mouse or test real touch hardware, native file dialogs
  or operating-system windows. Report this boundary accurately.
- Before and after each meaningful interaction, capture the relevant browser
  state and verify the expected visible outcome. Check console and network
  evidence where useful. A click event alone is not a pass.
- Test menu/dropdown open, hover, selection, outside click, Escape and keyboard
  operation; all form states; validation, loading, success and error; pagination,
  filter/sort combinations; upload/download; responsive breakpoints; focus order
  and target overlap. Verify the resulting URL/API/database behavior as relevant.
- Use Playwright MCP for live exploratory interaction and the existing
  `@playwright/test` suite for repeatable regression/CI. Do not add a competing
  browser framework without a demonstrated coverage gap.
- Do not use page-provided WebMCP tools to replace visible UI interaction under
  test. Such tools bypass the UI and are not proof that a person can use it.
- Only one automation controller may own an extension-attached Chrome/Edge
  profile at a time. Never run Playwright MCP and `playwright-cli attach`
  concurrently against the same profile or tab.
- The real browser profile is sensitive. Never read, print, save, restore or
  export cookies, bearer tokens, authentication state or local/session storage.
  Storage capability is for isolated synthetic contexts only. Screenshots,
  snapshots, traces, recordings, network payloads and downloaded files may
  contain PII; minimize, redact and discard rather than placing raw content in
  chat, logs, PRs or repository artifacts.
- If the extension/MCP is unavailable, state that real-session testing is
  unverified. An isolated Playwright session is a valid fallback for synthetic
  flows, but it is not the same as the user's authenticated browser session.

## Data, security and application behavior

Trace important journeys through UI → schema/validation → server action/route →
DAL → Supabase table/RPC/grants/RLS/Storage → external side effect/outbox. For
each relevant role, test both permitted and denied paths: anonymous, candidate,
employer/company member, company admin and platform admin. Verify authorization
at the server/database boundary; a hidden button is not a security control.

Inspect migration history against actual schema, function EXECUTE grants,
default privileges, RLS policy composition, SECURITY DEFINER ownership/search
path, Storage object ownership, Auth/session state, webhook signatures,
idempotency, concurrency and audit trails. Use local Supabase/pgTAP for
repeatable database validation. Never use production as a scratch database or
export live CVs, applications, payment evidence, private messages, user tables
or credentials.

Respect current product decisions: manual bank transfer is not card checkout;
candidate AI/CV output is untrusted until the candidate reviews and saves it;
locale support must be measured from actual routing/messages/metadata/RTL/tests,
not a target roadmap. Never invent users, employers, vacancies, counts,
verification, payments, legal compliance or integration status.

## Verification and remediation loop

Run the narrowest relevant tests first, then the full affected suite where the
task requires it:

- `bun run lint`
- `bun run typecheck`
- `bun run check:frontend-source`
- `bun run test:unit`
- `bun run test:security`
- `bun run test:integration`
- `bun run db:start` → `bun run test:db` → `bun run db:stop` (only stop a
  stack started by this task)
- `bun run build` with a throwaway `NEXT_DIST_DIR`
- `bun run test:e2e`
- `bun run test:visual` and the existing axe accessibility E2E coverage
- `bun run test:lighthouse` after the production build; inspect median mobile HTML/JSON reports and CI artifact

Read CI job logs and artifacts. The required `Quality, database and E2E`
aggregator must finish successfully; pending, skipped, blocked, failed and
not-run are different states. Never call CI green while required work remains
pending or failed. Local developer-server E2E is not equivalent to CI's seeded
Supabase + production standalone-server workflow.

When fixing is in scope, reproduce the issue, identify its root cause, make the
smallest safe change, add or correct a regression test, rerun the relevant
checks, and repeat the same browser interaction. Inspect the complete diff and
scan for accidental secrets before commit/push. Do not fix by weakening a
security test, widening RLS/Storage, suppressing an assertion, or updating a
visual baseline before confirming the intended design.

## Evidence-based report

For every finding record: severity P0–P3, confidence, branch/commit, route,
locale, role, viewport, exact reproduction, expected/actual behavior, relevant
screenshot/trace/console/network/API/DB evidence, impact, confirmed root cause,
narrow fix and regression result. Mark every coverage item `passed`,
`failed`, `blocked`, `not-run` or `not-applicable`; give a reason for each
unverified area. Never say "fully tested", "secure", "fixed", "production-ready"
or "accessible" beyond the evidence collected.
