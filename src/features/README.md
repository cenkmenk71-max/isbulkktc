# Domain feature modules

V4 is a modular monolith. Domain rules live in feature modules and are enforced
again at the database boundary; a Server Action or a client-side role value is
never the final authorization decision.

## Implemented user-facing verticals

- **identity** — localized registration, sign-in, sign-out, password recovery,
  confirmation, OAuth configuration gates, account status and self-service
  account-deletion attempt.
- **companies** — company creation, membership-scoped workspace, company profile
  submission/review and public employer directory.
- **candidates** — private candidate profile editing, application history and
  status tracking. CVs are processed transiently on the server, may be sent to
  configured Gemini or Groq providers, and produce an editable draft; the
  original file is not stored.
- **jobs / applications** — public job search/detail, imported source listings,
  candidate application submission and status transitions, employer application
  review/detail, plus server/database operations for job drafts, moderation,
  package entitlement and publication.
- **billing / manual package requests** — the package catalogue captures the
  selected 1/7/30-day job duration and hands off to WhatsApp or email. For a
  signed-in member of a verified company with aligned package configuration,
  the server records a unique, price-snapshotted request before opening the
  external contact draft. An AAL2 admin confirms the bank transfer using its
  statement reference; the same database transaction activates the
  company_job_package_assignments entitlement and keeps the request history.

## Important implementation boundaries

The job lifecycle is not yet a complete employer/admin product flow. The
employer-facing job create/edit/list UI and the platform-admin job-moderation
queue UI are absent even though their Server Actions, DAL functions and
PostgreSQL RPCs exist. Do not describe job authoring or moderation screens as
available until those routes and their E2E coverage ship.

The package request work is being delivered on a feature branch and is not
production-enabled until its migration, schema-history reconciliation, CI and
QA proof are complete. It does not add online checkout, card payments, public
IBAN display, receipt uploads, or a customer credit wallet. Rights are based on
concurrent active listing capacity plus the selected per-listing duration.
The public listing_plans code and operational job_packages code must match;
the migration maps the existing production aliases while preserving package
UUIDs and fails on ambiguous duplicate codes.

The credit-ledger package path is not used to publish these job listings.
Publication continues to enforce the existing company_job_package_assignments
snapshot through the database.

## Not implemented / placeholder modules

- credit-ledger, ministry, and resumes still need separate complete domain
  workflows. The applications/ directory is also a placeholder; application
  domain code currently lives in jobs/.
- Online checkout and card payment processing are intentionally out of scope.
- chat is a separately gated support integration; its presence does not mean
  candidate/employer AI chat is enabled.

## Security rules

- Modules do not mutate another domain's tables directly; use explicit
  server-side interfaces, DAL DTOs and reviewed database functions.
- Never accept candidate, platform_admin or employer authority from a client
  form or mutable Auth metadata. Company access is determined by active
  membership and permission within the specific company_id.
- Verify package rights, resource ownership, state transitions and idempotency
  on the server and again in PostgreSQL.
- External services require explicit adapters, timeouts, consent and a reviewed
  data-handling policy. Never present a fallback as end-to-end success.
- A vertical is complete only when its schema/migration, grants, positive and
  negative authorization tests, failure/idempotency behavior, UI, E2E coverage
  and operational runbook are all in place.
