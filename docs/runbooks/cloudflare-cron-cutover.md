# Cloudflare cron cutover — İşBul KKTC

## Amaç

Move the two production delivery schedules from Vercel Cron to the custom Cloudflare Worker without a period of duplicate dispatch. The app routes remain the source of truth; Cloudflare only invokes their existing authenticated handlers.

## Current state

- Vercel currently declares `/api/push/dispatch` and `/api/cron/send-application-notifications` every five minutes in `vercel.json`.
- The custom Cloudflare Worker wrapper invokes those same route handlers in-process.
- Production Worker cron is **off by default**. It is enabled only when both `BUILD_ENVIRONMENT=production` and `CLOUDFLARE_CRON_ENABLED=true`.
- QA has no scheduled trigger, regardless of `CLOUDFLARE_CRON_ENABLED`.
- Do not use the Cloudflare scheduled trigger on the QA project. QA tests use an isolated database and test credentials only.

## Pre-cutover gates

1. QA Worker is deployed from reviewed code and its exact İşBul QA Supabase project.
2. Runtime bindings are verified, including `CRON_SECRET` (or both dedicated fallback secrets), the QA/production Supabase service role as appropriate, and email/push provider credentials.
3. The in-process scheduled handler passes its unit tests and manual QA dispatch tests. Verify both endpoints return their expected success contract using test inboxes/subscriptions; do not contact production users.
4. Database claim/finish RPCs are confirmed idempotent and safe under concurrent invocation.
5. The production Worker is deployed with cron disabled and the HTTP app is validated before public routing.
6. Rollback and account cost/usage approvals are documented.

## Cutover order

1. Confirm the production Worker application is READY and its HTTP route/DNS cutover is approved separately.
2. Disable the Vercel Cron entries in `vercel.json` in the production cutover commit and ensure the old Vercel project cannot continue dispatching. Do not rely solely on a paused web deployment: confirm the Cron configuration is no longer active.
3. Deploy the production Worker with `CLOUDFLARE_CRON_ENABLED=true`. This is the only supported way to create the production five-minute schedule.
4. Verify the Cloudflare Worker configuration shows exactly one `*/5 * * * *` trigger and check its first scheduled execution/observability logs. Confirm both endpoints complete without duplicate claims or duplicate sends.
5. Keep `CLOUDFLARE_CRON_ENABLED` absent/false in all QA and preview builds.

## Rollback

- To stop Cloudflare scheduled dispatch, deploy the production Worker with `CLOUDFLARE_CRON_ENABLED=false` (or unset). Verify the trigger is removed.
- Re-enable Vercel Cron only if Vercel is independently healthy, the Vercel deployment is serving traffic, and Cloudflare's trigger has been confirmed removed. Never enable both schedulers at the same time.
- If Vercel remains unavailable, do not claim a rollback to Vercel is viable; restore service through the Cloudflare route only after the Worker HTTP path is proven healthy.

## Security

- Cron secrets are encrypted Worker secrets, never public bindings or source literals.
- Never log bearer secrets, payloads, recipient addresses, or subscription endpoints.
- The scheduled handler calls the local Worker route handler; it must not make an outbound request to the public hostname.
- Treat any non-2xx route response as a failed scheduled execution and alert via Worker observability.
