# /verified-delivery

Produce the final, truthful delivery summary after a QA/remediation cycle.

Usage: invoke `/verified-delivery` at the end of a cycle. Execution-capable (Code agent mode).

## Outputs
Write the final run directory under `qa/reports/<date>-<commit>/` (never overwrite previous runs):
1. 00-executive-summary.md — overall state, risk, tool readiness, critical findings
2. 01-tool-environment-preflight.md — tool-inventory summary
3. 02-route-feature-coverage.md — routes/features discovered and coverage
4. 03-role-journey-coverage.md — visitor/candidate/employer journey coverage
5. 04-functional-e2e.md — E2E results, failures categorized (env-related vs real bugs)
6. 05-visual-ui-ux.md — visual design review and regression
7. 06-accessibility-localization.md — axe results, keyboard, RTL, locales
8. 07-api-database-rls-storage.md — API contracts, Supabase/RLS/Storage results
9. 08-security.md — Semgrep, Trivy, ZAP, manual security findings
10. 09-performance-load-resilience.md — Lighthouse, k6, resilience
11. 10-seo-html.md — SEO/HTML/route integrity
12. 11-product-logic.md — product logic and UX heuristic findings
13. 12-remediation-log.md — fixes applied, statuses, evidence
14. 13-regression-final-verification.md — post-fix regression results
15. 14-blocked-not-run-risks.md — blocked/not-run items with owner + reason
16. findings.json — machine-readable issue ledger
17. test-results.json — machine-readable test inventory
18. coverage-matrix.json — coverage percentages with explicit denominators
19. tool-inventory.json — per-tool smoke-test results

## Final overall state (choose exactly one)
- COMPLETE_WITH_OPEN_ISSUES: all mandatory feasible coverage executed; fixes verified; remaining
  issues explicitly listed. NOT a claim of zero defects.
- PARTIAL: meaningful testing occurred but one or more required domains/flows are incomplete.
- BLOCKED: central access/environment dependencies prevent meaningful completion.

## Required final statements (report separately)
- Discovered routes and feature/state units; units tested vs not tested.
- Visitor/candidate/employer flow coverage.
- Locale and viewport/browser coverage.
- API and database/role matrix coverage.
- Accessibility, security, performance, SEO checks executed.
- Tests passed/failed/flaky/blocked/not run.
- Issues found / verified fixed / open / blocked / false positive.
- Unresolved high-risk issues.
- All changed source/config/test/report files.
- Actual Git status/diff and final commit.

## Honesty standard
Do NOT claim completion for anything not executed and evidenced. A test count or green build is not
a substitute for feature coverage. Report any waived/unavailable test with owner/reason, never as a
pass. Never claim zero defects.

## Git / delivery
- Never force push, never bypass branch protection, never deploy as part of this task.
- Push only to confirmed intended remote/branch after verification gate passes and destination
  confirmed. If destination ambiguous or conflict detected, stop and report.
