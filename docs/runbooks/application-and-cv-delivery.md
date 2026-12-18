# Application and CV delivery runbook

## Two separate delivery lanes

### Administrator-managed platform listings

An administrator can bypass employer company verification and package activation for listings created and published manually by the platform. This exception is limited to the admin publishing RPC and the `admin_published` / `admin_application_delivery` job flags. It does not grant normal employer accounts the same bypass.

Before publication, an MFA-verified platform administrator must set the actual employer application e-mail address in **Admin → İlan moderasyonu → Başvuru ve CV teslimatı**. The address must be checked against the real employer's instructions or another trusted source. Never copy a public company contact number/e-mail into this field without confirming it is the intended CV recipient.

The admin page includes existing approved jobs and admin-published jobs that have no recipient, plus recent open applications for companies that have no active owner/recruiter membership. When a recipient is saved, recent applications with an actual, valid candidate-owned PDF are queued. Applications with no CV are shown separately and are not given a fabricated or borrowed document.

New applications to admin-managed listings must have a CV. The Edge Function retrieves the private PDF, checks the PDF signature/size, and sends it as a Resend attachment with the optional cover letter. The application is also visible in the candidate dashboard. The candidate can attach one of their own existing CVs to a legacy application that has no CV; this queues the direct email when the listing recipient is configured.

The admin recipient e-mail is stored in the dedicated `admin_job_application_recipients` table, whose row-level security is enabled and whose table privileges are revoked from public, anonymous, authenticated and service roles. Only MFA/AAL2-gated admin RPCs can configure/read it; the delivery worker uses the same restricted server-side functions. It is not stored in `jobs.application_contact_email` and is never returned by public job-detail/search RPCs.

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

## WhatsApp Business Platform delivery

WhatsApp is a real second delivery channel, not a `wa.me` link. Each admin-managed job can have an optional e-mail recipient, an optional employer WhatsApp application number, or both. If both are configured, e-mail is queued independently and WhatsApp is also queued only when the candidate selected the WhatsApp consent checkbox. If the job is WhatsApp-only, the candidate must consent before the application can be submitted.

A listing's public telephone number is only a suggested number for the admin. It is not proof that the number belongs to the employer's HR team or that the employer agreed to receive CVs on WhatsApp. The platform administrator must confirm both facts, enter the number in international E.164 format, and attest the employer's opt-in. The app stores the private number and consent timestamp in `admin_job_application_recipients`; public job search and detail endpoints expose only a boolean indicating channel availability, never the number.

The candidate's WhatsApp choice is stored on the application record. E-mail still proceeds if WhatsApp credentials are unavailable or the WhatsApp provider fails. A WhatsApp failure does not mark the e-mail failed, and an e-mail failure does not suppress WhatsApp. The two outboxes have separate retry counters and delivery state.

### Meta configuration

The Meta Business / WhatsApp Business Account must have an active registered business phone number and a long-lived system-user access token with the required WhatsApp Business messaging permissions. In the Vercel production project, configure these as encrypted server-side environment variables (never with a `NEXT_PUBLIC_` prefix):

- `META_WHATSAPP_ACCESS_TOKEN`
- `META_WHATSAPP_PHONE_NUMBER_ID`
- `META_WHATSAPP_API_VERSION=v27.0`
- `META_WHATSAPP_APPLICATION_TEMPLATE_NAME=isbulkktc_application_cv`
- `META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE=tr`
- `META_WHATSAPP_APP_SECRET`
- `META_WHATSAPP_VERIFY_TOKEN`

Create and obtain Meta approval for a **UTILITY** template named `isbulkktc_application_cv` in Turkish. It must use a **DOCUMENT** header (PDF attachment) and four body text parameters, in this order:

1. Job title
2. Company name
3. Candidate name
4. Application reference
5. Candidate cover letter (up to 800 characters; use a clear fallback when no cover letter is supplied)

Suggested template body:

`Yeni başvuru: {{1}} / {{2}}. Aday: {{3}}. Başvuru referansı: {{4}}. Ön yazı: {{5}}.`

Use a document header in the template. The worker uploads the candidate-owned PDF to the WhatsApp media endpoint and sends the approved template with that document attachment. The template must be approved and the WhatsApp Business account must be able to initiate the conversation before the channel can deliver.

Configure the Meta webhook URL as `https://isbulkktc.com/api/whatsapp/webhook`, with the Meta verify token configured above, and subscribe the WhatsApp Business Account to message status updates. The route verifies Meta's `X-Hub-Signature-256` HMAC-SHA256 signature over the raw body before writing any event. Invalid webhook signatures cannot change delivery state.

Until all Meta credentials and the approved template are configured, the WhatsApp outbox remains durably queued and the dispatcher reports `whatsapp_configured: false`; it does not mark messages as sent or delivered. E-mail delivery continues independently.

### WhatsApp status meanings

- `queued`: accepted into the durable WhatsApp delivery queue.
- `provider_accepted`: Meta accepted the API request and returned a `wamid`; this is not proof of delivery.
- `sent`: Meta reported that the message was sent.
- `delivered`: Meta reported delivery to the employer's WhatsApp account.
- `read`: Meta reported that the recipient read the message and read receipts are available.
- `failed`: Meta reported failure, or the worker exhausted its bounded retry policy.

The candidate dashboard displays the WhatsApp state separately from e-mail. A later `sent` callback cannot regress a message already marked `delivered` or `read`. Do not describe a provider-accepted message as delivered.

## Production acceptance checks

1. Admin configures an intended employer e-mail for an admin-managed listing; the public job payload must not reveal it.
2. A candidate submits with their own PDF; application row and private outbox must point to the same application and explicit recipient.
3. The worker claims the record once, verifies the private PDF bytes, and Resend returns a message ID.
4. A valid signed Resend `email.delivered` webhook changes the corresponding outbox state to `delivered`; invalid signatures cannot change it.
5. The candidate dashboard only reports `delivered` after that provider event, not merely after Resend accepted the send.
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

   Verify the new private recipient/settings/outbox tables, the five-argument `apply_to_job`, delivery-aware `list_my_applications`, RPC grants, forced RLS, and the revoked legacy `publish_approved_job(uuid)` before moving on. Keep the two outboxes private; do not make a client-readable policy to satisfy tests.

3. Deploy the matching `send-application-notifications` Edge Function from the same commit using the production project reference. The worker must return the new response contract (`direct_*` and `whatsapp_*` fields). Verify the cron calls this deployed function version, not a stale Edge Function version.

4. Only then deploy the matching Vercel application. Confirm the production server has the Resend sender/API configuration. For WhatsApp, confirm the Vercel-side Meta access token, phone-number ID, API version, approved template, app secret and verify token; leave the channel disabled until those values and the employer's opt-in are verified.

5. Run the production acceptance checks below with a real test application and a test employer recipient. A cron HTTP 200 with `claimed: 0` means only that the worker ran; it does not prove a specific CV was delivered. Require a matching outbox row and provider delivery webhook before reporting `delivered`.

The production database and Edge Function are not changed by CI. The CI Database job starts a fresh local Supabase stack and proves that all migrations and pgTAP tests work from an empty schema; it is not a remote-production schema-diff or deployment check.
