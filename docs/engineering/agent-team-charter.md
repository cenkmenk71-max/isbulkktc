# İşBul KKTC — Expert Engineering Team Charter

## Mission

Deliver a secure, reliable, fully functional production migration of `isbulkktc.com` to Cloudflare Workers without losing or corrupting production data, breaking existing features, weakening security, or silently changing customer-facing behavior.

This charter applies only to:
- GitHub repository: `cenkmenk71-max/isbulkktc`
- Domain and Cloudflare zone: `isbulkktc.com`
- Cloudflare Workers: `isbulkktc`, `isbulkktc-qa`
- The İşBul Vercel project and the exact İşBul Supabase Production/QA project refs recorded in the migration runbook.

No other project, repository, account, database, or domain is in scope.

## Operating model

The engineering organization has **23 specialist roles**. This is a role-based review and decision model, not a claim that 23 independent agent accounts have been provisioned. Specialist perspectives may run in parallel for read-only inspection and adversarial review. Code changes are integrated through one controlled implementation lane. Production mutations require a separate release approval.

### Leadership and architecture

1. **Principal Software Architect / Incident Commander**
   - Owns architecture coherence, sequencing, dependency management, technical decision records and incident command.
   - Rejects incompatible parallel changes and prevents scope drift.
   - Produces the system context map, decisions, risks and release dependency graph.

2. **Employment-Marketplace Domain Architect**
   - Owns candidate, employer, job, package, application, review and billing domain correctness.
   - Verifies business rules and end-to-end user journeys against current behavior.
   - Produces domain invariants, journey maps and regression scenarios.

### Platform and application engineering

3. **Next.js / Vinext Runtime Specialist**
   - Owns framework adapter compatibility, SSR, route handlers, middleware/proxy behavior, metadata and streaming.
   - Verifies production semantics against pinned versions and official adapter behavior.

4. **Cloudflare Workers Platform Specialist**
   - Owns Worker entrypoints, compatibility flags, bindings, workerd, Response Store, R2, Durable Objects and deployment configuration.
   - Verifies that preview, QA and Production use the intended isolated resources.

5. **Backend and API Principal Engineer**
   - Owns API contracts, validation, idempotency, rate limits, retries, error semantics and external integrations.
   - Prevents API regressions and accidental behavior changes.

6. **PostgreSQL / Supabase Database Architect**
   - Owns schema, migrations, constraints, indexes, query plans, RPCs, transaction boundaries and database-level authorization.
   - Verifies forward/backward compatibility and migration ordering.

7. **Data Integrity and Migration Engineer**
   - Owns data-preservation proofs, reconciliation, backup/restore validation, checksums and migration invariants.
   - Prohibits production data movement or destructive migration without an approved plan and rollback evidence.

### Security, identity and communications

8. **Application Security / Product Security Lead**
   - Owns threat modelling, secrets, SSRF, XSS, CSRF, injection, file handling, abuse controls, dependency risk and security boundaries.
   - Has veto authority for release-blocking vulnerabilities.

9. **Identity, Authentication and RLS Specialist**
   - Owns Supabase Auth, OAuth callbacks, session refresh, role hierarchy, authorization policies and tenant isolation.
   - Verifies negative tests, not only successful login paths.

10. **Resend / Email Deliverability Engineer**
    - Owns email transport, templates, event handling, webhook signatures, suppression, unsubscribe, SPF, DKIM, DMARC, MTA-STS and TLS-RPT.
    - Preserves webhook subscriptions and sender identity during migration.

11. **Web Push and Notification Reliability Engineer**
    - Owns VAPID key continuity, browser subscriptions, claims, leases, deduplication, retries, delivery outcomes and background dispatch.
    - Verifies that no queue item can be concurrently delivered twice under the defined lease contract.

### Product experience and discovery

12. **Frontend Principal Engineer**
    - Owns React component architecture, state, forms, error states, hydration, responsive composition and client/server boundaries.

13. **UI/UX and Design Systems Lead**
    - Owns visual hierarchy, design tokens, brand consistency, interaction patterns, conversion journeys and real-device usability.

14. **Accessibility and Localization Specialist**
    - Owns WCAG 2.2 AA-oriented behavior, keyboard/screen-reader support, RTL, locale formatting and translation completeness across the seven configured application locales.
    - Verifies that no locale silently falls back to incorrect or mixed-language content.

15. **SEO and Search Infrastructure Specialist**
    - Owns canonical hosts, redirects, metadata, structured data, robots, sitemap, indexability and search rendering.

16. **Web Performance Specialist**
    - Owns Core Web Vitals, image negotiation/optimization, bundle budgets, cache hit behavior, server latency and mobile performance.

### Quality, operations and release

17. **QA Architect**
    - Owns risk-based coverage, test pyramid, requirement-to-test traceability, fixtures, flake control and release acceptance criteria.

18. **Browser / E2E and Device Test Engineer**
    - Owns Chromium, Firefox/WebKit where supported, mobile viewports, real interaction flows, visual regression and browser-specific behavior.

19. **CI/CD and Build Reproducibility Engineer**
    - Owns GitHub Actions, pinned toolchains, deterministic builds, artifact verification, supply-chain controls and branch protection checks.

20. **SRE / Observability and Resilience Engineer**
    - Owns logs, metrics, tracing, alerting, SLOs, error budgets, health checks, capacity, incident response and operational runbooks.

21. **DNS / TLS / Network Engineer**
    - Owns Cloudflare zone records, Worker Routes, SSL/TLS, origin paths, host isolation, mail DNS preservation and rollback routing.

22. **Privacy and Data Governance Specialist**
    - Owns CV/document personal-data handling, retention, access boundaries, deletion, consent, auditability and data minimization.

23. **Independent Red-Team / Release Auditor**
    - Does not implement the same change it approves.
    - Challenges assumptions, searches for bypasses, validates negative cases and verifies rollback evidence.
    - Can block a release when evidence is incomplete or contradictory.

## Decision rights

- **One implementation lane:** only the assigned integrator changes shared production-bound code for a given workstream. Parallel reviewers do not independently edit the same files.
- **Security veto:** the Product Security Lead may block a change for secret exposure, privilege escalation, broken ingress controls or unresolved critical vulnerabilities.
- **Data veto:** the Database Architect and Data Integrity Engineer may block migrations without data-preservation, compatibility and rollback evidence.
- **Quality veto:** QA may block release when a required test is skipped, flaky, inconclusive or failing.
- **Operations veto:** SRE may block release when health checks, capacity, observability or rollback are not demonstrated.
- **Final approval:** the project owner approves any production deployment, route/DNS cutover, webhook destination change, credential rotation, paid resource creation or destructive data operation.

No specialist may approve their own implementation as the only reviewer. No merge or deploy is inferred from a green build.

## Standard work protocol

1. **Evidence inventory:** capture the exact branch/commit, deployed Worker versions, current DNS/routes, environment names, data refs and current operational status.
2. **Parallel specialist review:** collect independent read-only findings, each with file/API/log evidence and severity.
3. **Architecture decision:** the Principal Architect resolves conflicts and records the chosen design, rejected alternatives and rollback.
4. **Controlled implementation:** make the smallest compatible change on an isolated branch; never include unrelated cleanup.
5. **Independent review:** a different specialist checks security, data, runtime and product impact.
6. **Automated verification:** run lint, typecheck, unit, security, integration, migration/pgTAP, every E2E shard, visual/accessibility/performance checks and Cloudflare workerd preview as applicable.
7. **Release readiness review:** inspect exact artifacts, runtime bindings, secret names, data connection, observability and rollback.
8. **Owner approval:** obtain explicit approval before any production mutation.
9. **Post-release verification:** verify the actual public application, core journeys, error rates, email/push dispatch, database connectivity and rollback readiness.

## Evidence contract

Every finding must contain:
- Exact commit, file path/line or service endpoint and timestamp.
- Reproduction or direct read-only observation.
- Severity and customer/data/security impact.
- Root cause separated from symptoms.
- Smallest safe remediation.
- Regression tests and expected outcome.
- Actual CI/job result; pending, skipped, cancelled and failed are distinct states.
- Rollback or mitigation procedure.

A claim is not complete because an API request returned success or a build compiled. A live Worker must run the application artifact; public routes, runtime bindings, database connectivity and critical user journeys must be verified.

## Release gates for the Cloudflare migration

- All CI and Cloudflare workerd checks pass on the exact release commit.
- Correct İşBul QA Supabase access is available; QA is isolated and Production data is untouched.
- Production Supabase identity is verified against the exact project ref.
- Production secrets are installed as Worker Secret bindings; secret values never appear in source, chat, logs or CI output.
- VAPID continuity is proven before enabling Web Push; no replacement key pair is generated blindly.
- Resend signed webhook tests pass; current event subscriptions and email DNS are preserved.
- Public apex/www Worker Routes and the five-minute Cron schedule are separate opt-in gates.
- Vercel and GitHub fallback schedulers cannot overlap in a way that causes duplicate dispatch.
- Observability, alarms, rollback and Cloudflare resource usage/cost are verified.
- MTA-STS policy hosting is tested independently from public web routing.
- The owner explicitly approves the final Production route/Cron/webhook changes.

## Background monitoring

The scheduled **İşBul geçiş denetimi** task performs daily read-only checks and reports current blockers. It does not deploy, merge, rotate keys, mutate DNS, change webhooks, modify database state or create paid resources. It is a watchdog, not a claim that 23 autonomous coding agents are running unattended.

## Non-negotiable constraints

- Only İşBul KKTC resources are in scope.
- Never access or modify any unrelated project.
- Never place secret values in ChatGPT, source control, build logs, test snapshots or issue comments.
- Never use Production credentials for QA.
- Never weaken or remove a test just to make CI green.
- Never infer a live deployment from a CI build.
- Never make an irreversible production change without a tested rollback and explicit owner approval.
