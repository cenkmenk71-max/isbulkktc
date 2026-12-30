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
2. Runtime bindings are verified, including `CRON_SECRET` (or both dedicated fallback secrets), the correct İşBul QA/production Supabase service role, `RESEND_API_KEY`, and `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` for Web Push. The VAPID public key must match existing device subscriptions. Do not generate or rotate the pair until current production subscriptions have been inventoried; a new public key requires affected clients to subscribe again.
3. The in-process scheduled handler passes its unit tests and manual QA dispatch tests. Verify both endpoints return their expected success contract using synthetic QA inboxes and subscriptions; confirm the VAPID pair works with a synthetic QA browser. Do not contact production users.
4. Database claim/finish RPCs are confirmed idempotent and safe under concurrent invocation.
5. The production Worker is deployed with cron disabled and the HTTP app is validated before public routing.
6. Confirm the actual Workers plan and per-request/Cron CPU limits before enabling traffic. Cloudflare documents a 10 ms CPU limit on Workers Free and 5 minutes by default on Workers Paid; scheduled invocations have a 15-minute wall-time ceiling. Measure representative SSR, image and cron workloads on the actual plan rather than assuming `usage_model: standard` establishes the account tier. The connected Cloudflare grant currently cannot read billing (`billing:read`), so plan/usage and the first Response Store provisioning costs still require owner-side verification. Document rollback and cost/usage approval.

## Domain cutover

The daily `.github/workflows/candidate-job-announcements.yml` remains a separate GitHub Actions workflow and posts to `hooks.isbulkktc.com/api/email/engagement-digest`. Keep its dedicated bearer secret and consent gate independent from the five-minute Worker cron. `CANDIDATE_JOB_ANNOUNCEMENTS_READY` is currently `false`; do not enable it until the consent schema, recipient RPC and unsubscribe behavior are verified against the correct İşBul database.


The production Worker must receive four application hostnames after the application artifact is deployed and verified:

- `isbulkktc.com` — public production origin.
- `www.isbulkktc.com` — canonical-host redirect path to the apex.
- `hooks.isbulkktc.com` — mail-ingress origin; `src/proxy.ts` allows only the exact authenticated POST routes on this host.
- `mta-sts.isbulkktc.com` — serves `/.well-known/mta-sts.txt` for RFC 8461.

Use Cloudflare **Worker Custom Domains** for these exact hostnames after the Production Worker is READY. Cloudflare creates the necessary DNS records and TLS certificates for a Custom Domain. Do not attach these hosts to the placeholder Worker. Verify the apex and `www` public pages, the two allowlisted `hooks` POST handlers, and the MTA-STS policy response on the dedicated host. MTA-STS must remain `mode: testing` until reports justify enforcement, and its `mx:` line must continue to match the live inbound MX host `receive-euw1.forge.rmta.net`.

Preserve the mail DNS records: apex MX, SPF, DKIM, DMARC, `send`, `rsend`, and the `_mta-sts` TXT identifier. The only existing mail-adjacent CNAMEs that change origin in this cutover are `hooks` and `mta-sts`; verify their resulting records and HTTPS behavior individually. Do not bulk-replace zone records.

## Cutover order

1. Deploy the Production Worker app with cron disabled (`CLOUDFLARE_CRON_ENABLED` unset or `false`) and verify its deployed version and runtime bindings.
2. Attach the four Worker Custom Domains above, then validate all public routes, canonical redirects, `hooks` auth, MTA-STS and unchanged mail DNS.
3. In the approved production cutover commit, remove the two Vercel Cron entries from `vercel.json`. Set the GitHub repository variable `CLOUDFLARE_PUSH_CRON_ACTIVE=true` to skip the existing GitHub push fallback. Keep both switches unset until this exact cutover is ready; queued notification rows remain in the database during the handoff.
4. Deploy the Production Worker with `CLOUDFLARE_CRON_ENABLED=true`. This is the only supported way to create the Cloudflare production five-minute schedule.
5. Verify the Cloudflare Worker configuration shows exactly one `*/5 * * * *` trigger and check its first scheduled execution/observability logs. Confirm both endpoints complete using synthetic QA/test recipients and there is no duplicate Vercel/GitHub dispatch.
6. Keep `CLOUDFLARE_CRON_ENABLED` absent/false in every QA and preview build. Keep `CLOUDFLARE_PUSH_CRON_ACTIVE` unset until Cloudflare is actually running the production trigger.

## Rollback

- To stop Cloudflare scheduled dispatch, deploy the production Worker with `CLOUDFLARE_CRON_ENABLED=false` (or unset). Verify the trigger is removed.
- Re-enable Vercel Cron only if Vercel is independently healthy, the Vercel deployment is serving traffic, and Cloudflare's trigger has been confirmed removed. Never enable both schedulers at the same time.
- If Vercel remains unavailable, do not claim a rollback to Vercel is viable; restore service through the Cloudflare route only after the Worker HTTP path is proven healthy.

## Security

- Cron secrets are encrypted Worker secrets, never public bindings or source literals.
- Never log bearer secrets, payloads, recipient addresses, or subscription endpoints.
- The scheduled handler calls the local Worker route handler; it must not make an outbound request to the public hostname.
- Treat any non-2xx route response as a failed scheduled execution and alert via Worker observability.
