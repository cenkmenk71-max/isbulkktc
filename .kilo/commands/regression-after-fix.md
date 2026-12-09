# /regression-after-fix

Run targeted regression verification after a confirmed defect fix.

Usage: invoke `/regression-after-fix` with the fix scope (issue ID(s) or changed files). It is
execution-capable (Code agent mode), not Plan-only.

## Preconditions
- A fix has been implemented in a bounded change set on a dedicated branch/worktree.
- Pre-fix evidence and a failing test for the defect exist (from /full-quality-cycle remediation loop).
- Working tree baseline recorded (`git status --short --branch`, HEAD commit).

## Steps
1. Confirm the exact files changed (`git diff --stat`) and that no unrelated changes are included.
2. Run the exact browser journey / E2E test that originally exposed the defect:
   - `bunx playwright test <failing-spec> --workers=1 --reporter=list`
   - Capture post-fix screenshot/trace; compare to pre-fix visual output where relevant.
3. Run targeted unit/component/API/database/security checks for the changed surface:
   - `bun run typecheck`
   - `bun run lint` (on changed files)
   - relevant `tests/unit`, `tests/security`, `tests/integration` suites
   - local pgTAP/RLS tests if database/Storage changed (Docker/WSL2 required — BLOCKED if absent)
4. Run regression checks for affected roles, locales, breakpoints, and neighboring features:
   - `bun run test:e2e` critical journeys (smoke subset)
   - `bun run test:unit` and `bun run test:security` full suites
   - Lighthouse CI on affected routes if performance/SEO surface changed
5. Independent reviewer inspects the diff, test evidence, and residual risks.
6. Update the canonical issue ledger (`qa/reports/<run>/findings.json`):
   - CONFIRMED_FIXED: fix implemented and verification passed
   - IDENTIFIED_NOT_FIXED: confirmed issue remains
   - NOT_VERIFIED: change made but adequate verification not completed
   - BLOCKED: explicit environment/permission dependency
   - FALSE_POSITIVE: evidence proves original alert is not a defect

Stop/approval gate: do NOT mark CONFIRMED_FIXED unless the exact reproducing journey passes AND
regression suites are green. High-risk changes (auth, authorization, RLS, Storage/CV, payments,
data migrations) require independent reviewer + negative-path test proving the prohibited action is
rejected, plus intended positive-path test.

## Git / delivery
- Never force push, never bypass branch protection, never deploy.
- Before commit: `git diff`, `git status`, `git diff --check`, lockfile changes, secret scan.
- Push only to confirmed intended remote/branch after verification gate passes and destination confirmed.
