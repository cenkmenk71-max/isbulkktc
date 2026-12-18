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

## WhatsApp

WhatsApp is a separate optional notification channel. It must not be enabled until the platform has a verified WhatsApp Business phone number, a Meta Cloud API token and phone-number ID, an approved utility template, and documented recipient opt-in. The app must store and check employer consent before any business-initiated WhatsApp message. Do not send CV files or candidate personal data through a generic `wa.me` link. Until these Meta-side requirements are configured and tested with an opted-in recipient, the product must not label WhatsApp delivery as active.

## Production acceptance checks

1. Admin configures an intended employer e-mail for an admin-managed listing; the public job payload must not reveal it.
2. A candidate submits with their own PDF; application row and private outbox must point to the same application and explicit recipient.
3. The worker claims the record once, verifies the private PDF bytes, and Resend returns a message ID.
4. A valid signed Resend `email.delivered` webhook changes the corresponding outbox state to `delivered`; invalid signatures cannot change it.
5. The candidate dashboard only reports `delivered` after that provider event, not merely after Resend accepted the send.
6. A normal employer listing continues to require company verification and active membership; normal employer notifications stay in the dashboard/mail queue.
