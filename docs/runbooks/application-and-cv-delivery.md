# Application and CV delivery runbook

## Two separate delivery lanes

### Administrator-managed platform listings

An administrator can bypass employer company verification and package activation for listings created and published manually by the platform. This exception is limited to the admin publishing RPC and the `admin_published` / `admin_application_delivery` job flags. It does not grant normal employer accounts the same bypass.

A private HR e-mail override is optional in **Admin → İlan moderasyonu → Başvuru ve CV teslimatı**. When no override is saved, the destination hierarchy is: (1) private admin override, (2) the e-mail published on the job, (3) the company's public profile e-mail. The address should be checked against the employer's instructions before saving a private override. The public e-mail fields are already visible to signed-in candidates under the contact-visibility rules.

The admin page includes existing approved jobs and admin-published jobs, plus recent open applications for companies that have no active owner/recruiter membership. Saving a private override queues eligible existing applications with an actual, valid candidate-owned PDF. New applications use the public e-mail fallback automatically. Historical applications are not bulk-sent to newly discovered public addresses; this avoids unexpectedly forwarding old candidate CVs. Applications with no CV are shown separately and are never given a fabricated or borrowed document.

New applications to admin-managed listings must have a CV. If an e-mail destination exists, the Edge Function retrieves the private PDF, checks the PDF signature/size, and sends it as a Resend attachment with the optional cover letter. The application is also visible in the candidate dashboard. If no e-mail exists but the job/company has a public phone number, the candidate receives a normal WhatsApp handoff link, downloads their private PDF through the owner-authorized resume route, attaches the PDF in WhatsApp and taps Send manually. Opening the link does not count as sending and the platform does not claim that manual delivery was verified.

A private HR e-mail override is stored in `admin_job_application_recipients`, whose row-level security is enabled and whose table privileges are revoked from public, anonymous, authenticated and service roles. Only MFA/AAL2-gated admin RPCs can configure/read it; the delivery worker uses the same restricted server-side functions. It is not stored in `jobs.application_contact_email` and is never returned by public job-detail/search RPCs. The public job/company e-mail used as a fallback remains subject to candidate contact-visibility rules.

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

## Normal WhatsApp handoff (no Business API)

The paid WhatsApp Business Platform/Cloud API is not used by the candidate application flow. No Meta business token, paid template, provider API call, WhatsApp outbox message or delivery webhook is required for the normal handoff.

For an admin-managed listing with no usable e-mail destination, the candidate can continue when a public phone number is available on the job or company profile. The site stores the application and CV reference, then presents a `wa.me` link with a prefilled application message. The candidate downloads their own private PDF through `/api/resumes/[id]/download`, opens WhatsApp, attaches the PDF and taps Send. The link cannot attach the private PDF automatically.

The candidate dashboard exposes this action as `candidate_action_required`. This is not a sent, provider-accepted, delivered or read status. Opening WhatsApp, opening the chat, downloading the CV, or returning to the site does not prove that the candidate tapped Send. The platform deliberately does not convert the manual handoff into a delivery receipt and never displays it as delivered.

E-mail always takes precedence. The server resolves the destination from the private admin HR override, then the job's application e-mail, then the company's public profile e-mail. If a valid e-mail exists, the CV is sent as a PDF attachment through Resend; the WhatsApp handoff is not shown for that application. If there is no e-mail, the public job/company phone is used only for the candidate-side WhatsApp link. Private Meta/API-only recipient numbers are never returned by the handoff RPC.

Legacy WhatsApp Business Platform infrastructure and outbox tables remain in the database for compatibility with prior records. The production WhatsApp setting remains disabled and the candidate application action always sends `_allow_whatsapp_delivery = false`. Do not add Meta credentials or re-enable the paid channel for this product path.

## Production acceptance checks

1. A private admin HR e-mail override, when supplied, takes precedence over the job e-mail and company public e-mail; otherwise the public fallback hierarchy is used.
2. A candidate submits with their own PDF; the application row and direct e-mail outbox point to the same application and resolved employer e-mail.
3. The e-mail worker claims the record once, verifies the private PDF bytes, and Resend returns a message ID. The candidate dashboard only reports `delivered` after a valid signed Resend `email.delivered` webhook.
4. For a listing with no e-mail but a public phone, the application succeeds without creating a WhatsApp Business outbox row; only that candidate can retrieve their own handoff phone and download their own CV.
5. The dashboard reports `candidate_action_required` until the candidate completes the normal WhatsApp send. Opening a chat or downloading a CV never becomes `sent` or `delivered`.
6. A normal employer listing continues to require company verification and active membership; normal employer notifications stay in the dashboard/mail queue.

## Production rollout order and schema compatibility

Do not deploy the Next.js application before the database contract and Edge Function are ready. The new application calls the five-argument `apply_to_job` RPC and expects the delivery-status fields from `list_my_applications`. A four-argument compatibility wrapper is retained for the currently deployed `main` app during rollout; it forwards to the five-argument implementation with WhatsApp consent forced to `false`. The two-argument and three-argument CV-less entry points stay removed. Keep the four-argument wrapper until all old app instances have been retired.

1. Take/verify a production backup. Compare the exact Git migration filenames with both production histories: `public._applied_migrations` (the legacy exact-filename deployment ledger) and `supabase_migrations.schema_migrations` (the Supabase CLI version ledger). Do not use `supabase db push`, bulk `migration repair`, or bulk ledger inserts while those histories disagree. A version recorded in one ledger is not proof that the corresponding current file ran; check the resulting tables, columns, RPC identity signatures, function grants, RLS policies and data effects before classifying a file as applied, renamed, superseded or pending.

   **Audit snapshot, 2026-12-18:** the production legacy ledger contained 64 exact filenames while the GitHub `main` branch contained 149 migration files; the Supabase CLI history contained 136 version rows and ended at `20261217201445`. These counts are not an instruction to insert missing rows or replay every absent filename. Several files have renamed/equivalent version entries or data effects already present. Reconcile each difference against the live schema before changing either history.

2. After that reconciliation, apply the four application-delivery migrations in this order, each in a transaction and only once its preconditions have been checked:

   - `20261217210000_v4_admin_application_delivery.sql`
   - `20261217220000_v4_private_application_recipients.sql`
   - `20261217230000_v4_multichannel_whatsapp_application_delivery.sql`
   - `20261218110000_v4_require_verified_employer_email.sql`
   - `20261222143000_v4_public_employer_contact_application_handoff.sql` (apply after verifying the public e-mail fallback, candidate-only WhatsApp handoff RPC, and updated email claim function)

   Verify the new private recipient/settings/outbox tables, the five-argument `apply_to_job`, delivery-aware `list_my_applications`, RPC grants, forced RLS, and the revoked legacy `publish_approved_job(uuid)` before moving on. Keep the two outboxes private; do not make a client-readable policy to satisfy tests.

3. Deploy the matching `send-application-notifications` Edge Function from the same commit using the production project reference. The worker must return the new response contract (`direct_*` and `whatsapp_*` fields). Verify the cron calls this deployed function version, not a stale Edge Function version.

4. Only then deploy the matching Vercel application. Confirm the production server has the Resend sender/API configuration. For WhatsApp, confirm the Vercel-side Meta access token, phone-number ID, API version, approved template, app secret and verify token; leave the channel disabled until those values and the employer's opt-in are verified.

5. Run the production acceptance checks below with a real test application and a test employer recipient. A cron HTTP 200 with `claimed: 0` means only that the worker ran; it does not prove a specific CV was delivered. Require a matching outbox row and provider delivery webhook before reporting `delivered`.

The production database and Edge Function are not changed by CI. The CI Database job starts a fresh local Supabase stack and proves that all migrations and pgTAP tests work from an empty schema; it is not a remote-production schema-diff or deployment check.
