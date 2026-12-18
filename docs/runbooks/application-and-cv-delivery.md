# Application and CV delivery runbook

## Two separate delivery lanes

### Administrator-managed platform listings

An administrator can bypass employer company verification and package activation for listings created and published manually by the platform. This exception is limited to the admin publishing RPC and the `admin_published` / `admin_application_delivery` job flags. It does not grant normal employer accounts the same bypass.

The administrator may set a verified, private employer application e-mail in **Admin → İlan moderasyonu → Başvuru ve CV teslimatı**. This optional override takes priority. When it is blank, the application flow falls back to the listing's application e-mail and then the company's public e-mail. If no e-mail exists, a visible listing/company phone enables the candidate to share their own PDF through the regular WhatsApp app. No paid WhatsApp Business API is used.

The admin page includes existing approved jobs and admin-published jobs that have no recipient, plus recent open applications for companies that have no active owner/recruiter membership. When a recipient is saved, recent applications with an actual, valid candidate-owned PDF are queued. Applications with no CV are shown separately and are not given a fabricated or borrowed document.

New applications to admin-managed listings must have a CV. The Edge Function retrieves the private PDF, checks the PDF signature/size, and sends it as a Resend attachment with the optional cover letter. The application is also visible in the candidate dashboard. The candidate can attach one of their own existing CVs to a legacy application that has no CV; this queues the direct email when the listing recipient is configured.

An optional admin e-mail override is stored in the dedicated `admin_job_application_recipients` table, whose row-level security is enabled and whose table privileges are revoked from public, anonymous, authenticated and service roles. Only MFA/AAL2-gated admin RPCs can configure/read it. It is not copied into `jobs.application_contact_email`; the public job-detail/search RPCs continue to redact admin-only recipient details.

### Normal employer-created listings

The regular employer process remains unchanged: account registration, company profile/claim, company review/verification, package/payment activation, and active owner/recruiter membership. Applications from these jobs continue through the company-membership notification queue and the secure employer dashboard. The admin direct-mail RPC rejects attempts to divert a listing with a normal active company owner/recruiter into the manual delivery lane (unless it is explicitly an admin-published listing).

## Delivery status meanings

- `queued`: accepted into the durable application e-mail queue.
- `provider_accepted`: Resend accepted the send request and returned a message ID. This is not proof of inbox delivery.
- `delivered`: a signed Resend `email.delivered` event was received and saved.
- `delayed`: Resend reported a temporary delivery delay.
- `bounced` / `complained` / `failed`: delivery did not succeed or the recipient complained; review the destination and provider event before retrying.

Resend webhook signature verification must remain enabled. Subscribe the production webhook to `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, and `email.suppressed`. The app uses the production `RESEND_WEBHOOK_SECRET`; never place it in source control.

## Cron and retries

The Supabase `send-application-notifications` cron invokes the Edge Function every minute. Vercel Cron is a fallback. Both call the same `SKIP LOCKED` outbox claim functions; a notification can be claimed by only one worker. Failed records use bounded backoff and stop after ten attempts. Do not reset exhausted records blindly: inspect the provider event/logs and destination first. The Resend idempotency key is stable per outbox record so retrying the same record does not intentionally create duplicate messages.

After an Edge Function deploy, verify recent `cron.job_run_details` rows and HTTP response codes. A `200` with `claimed: 0` means the worker ran successfully but there was no eligible work; it does not prove a specific employer received a message.

## Candidate-initiated WhatsApp CV sharing

WhatsApp is a free, candidate-started fallback and is used only when an admin-managed listing has no usable e-mail recipient. E-mail always has priority: the application RPC resolves the destination in this order:

1. Optional private e-mail override configured by an MFA-verified administrator.
2. The listing's \`application_contact_email\`.
3. The company's \`public_email\`.

When any of these addresses exists, the candidate does not see a WhatsApp opt-in control. The application and candidate-owned PDF are committed atomically, and the direct e-mail outbox sends the PDF as a Resend attachment. The e-mail worker validates the private PDF signature and size before sending it.

When no e-mail exists but the admin-managed listing has an application phone or the company has a public phone, the candidate must explicitly consent to the manual WhatsApp step. The application stores that choice as \`whatsapp_delivery_consent\`; it does **not** create a WhatsApp provider outbox row.

The success screen and Candidate Dashboard use the authenticated candidate's existing \`/api/resumes/[id]/download\` route to load their private PDF. On browsers that support file sharing, the page invokes the native Web Share API with the PDF file. The candidate selects WhatsApp in the device share sheet and taps **Send** in WhatsApp. If native file sharing is unavailable, the page offers a private PDF download and opens the \`wa.me\` chat with a prefilled message; the candidate attaches the downloaded PDF manually.

A WhatsApp URL cannot attach a private file automatically. Opening WhatsApp, opening the share sheet, or returning to the site is **not** proof that a message was sent. The candidate dashboard keeps the status as \`candidate_action_required\` and explicitly says that the platform cannot verify a manual send. It must never convert that status to \`sent\`, \`delivered\`, or \`read\` based on a client-side click or Web Share API completion.

The paid WhatsApp Business Platform / Cloud API path is intentionally disabled. \`is_whatsapp_application_delivery_enabled()\` returns false, attempts to enable the paid provider are rejected, and the admin UI no longer accepts a WhatsApp API destination or Meta template configuration. Legacy WhatsApp outbox rows remain private and unclaimed; new applications do not enqueue them.

## Production acceptance checks

1. For an admin-managed listing with no private override but a company public e-mail, a candidate application is accepted and the direct e-mail outbox receives that exact address. The public job payload still does not expose any private override.
2. A candidate submits with their own PDF; the application row and private e-mail outbox point to the same application and resolved recipient.
3. The worker claims the e-mail record once, verifies the private PDF bytes, and Resend returns a message ID.
4. A valid signed Resend `email.delivered` webhook changes the corresponding e-mail outbox state to `delivered`; invalid signatures cannot change it.
5. If no e-mail exists but a public phone exists, the candidate must consent; the application dashboard returns `candidate_action_required` and the candidate-owned phone destination. No WhatsApp provider outbox row is created and no delivered status is claimed.
6. A normal employer listing continues to require company verification and active owner/recruiter membership; its applications stay in the normal employer workflow.

## Production rollout order and schema compatibility

Do not deploy the Next.js application before the database contract and Edge Function are ready. The new application calls the five-argument `apply_to_job` RPC and reads the candidate-only manual share destination from `list_my_applications_with_whatsapp_handoff`. A four-argument compatibility wrapper is retained for the currently deployed `main` app during rollout; it forwards to the five-argument implementation with WhatsApp consent forced to `false`. The two-argument and three-argument CV-less entry points stay removed. Keep the four-argument wrapper until all old app instances have been retired.

1. Take/verify a production backup. Compare the exact Git migration filenames with both production histories: `public._applied_migrations` (the legacy exact-filename deployment ledger) and `supabase_migrations.schema_migrations` (the Supabase CLI version ledger). Do not use `supabase db push`, bulk `migration repair`, or bulk ledger inserts while those histories disagree. A version recorded in one ledger is not proof that the corresponding current file ran; check the resulting tables, columns, RPC identity signatures, function grants, RLS policies and data effects before classifying a file as applied, renamed, superseded or pending.

   **Audit snapshot, 2026-12-18:** the production legacy ledger contained 64 exact filenames while the GitHub `main` branch contained 149 migration files; the Supabase CLI history contained 136 version rows and ended at `20261217201445`. These counts are not an instruction to insert missing rows or replay every absent filename. Several files have renamed/equivalent version entries or data effects already present. Reconcile each difference against the live schema before changing either history.

2. After that reconciliation, apply the four application-delivery migrations in this order, each in a transaction and only once its preconditions have been checked:

   - `20261217210000_v4_admin_application_delivery.sql`
   - `20261217220000_v4_private_application_recipients.sql`
   - `20261217230000_v4_multichannel_whatsapp_application_delivery.sql`
   - `20261218110000_v4_require_verified_employer_email.sql`

   Verify the new private recipient/settings/outbox tables, the five-argument `apply_to_job`, delivery-aware `list_my_applications`, RPC grants, forced RLS, and the revoked legacy `publish_approved_job(uuid)` before moving on. Keep the two outboxes private; do not make a client-readable policy to satisfy tests.

3. Deploy the matching `send-application-notifications` Edge Function from the same commit using the production project reference. The worker must return the new response contract (`direct_*` and `whatsapp_*` fields). Verify the cron calls this deployed function version, not a stale Edge Function version.

4. Only then deploy the matching Vercel application. Confirm the production server has the Resend sender/API configuration. For WhatsApp, confirm the Vercel-side Meta access token, phone-number ID, API version, approved template, app secret and verify token; leave the channel disabled until those values and the employer's opt-in are verified.

5. Run the production acceptance checks below with a real test application and a test employer recipient. A cron HTTP 200 with `claimed: 0` means only that the worker ran; it does not prove a specific CV was delivered. Require a matching outbox row and provider delivery webhook before reporting `delivered`.

The production database and Edge Function are not changed by CI. The CI Database job starts a fresh local Supabase stack and proves that all migrations and pgTAP tests work from an empty schema; it is not a remote-production schema-diff or deployment check.
