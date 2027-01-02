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
6. Confirm the actual Workers Free plan and validate the explicit 10 ms per-invocation CPU budget against representative SSR, image and Cron workloads. Do not assume `usage_model: standard` establishes the account tier. Read-only zone analytics (2026-12-26 through 2027-01-02 UTC) estimate about 26,428 total requests and 13,743 HTML requests for seven days, averaging 3,775 total requests/day and 1,963 HTML requests/day. These are current zone totals while the app still runs on the legacy origin; the Worker is not routed yet, and static assets are excluded from Worker-first routing. The connected Cloudflare grant cannot read billing (`billing:read`), so actual plan and free-quota status remain unverified. No paid upgrade or auto-recharge is permitted.

## Free-tier KV data-cache validation

The application does not cache session-bearing HTML at the CDN. next.config.ts sends private, no-cache, no-store, max-age=0, must-revalidate for application pages; keep this policy unchanged. Static files are served through the Workers Assets binding and are excluded from runWorkerFirst, so they bypass Worker invocation where possible.

The pinned @vinext/cloudflare 1.5.1 kvDataAdapter backs only explicit Next data-cache entries, including unstable_cache. It does not configure a CDN response-cache adapter, R2 bucket, SQLite Durable Object or auxiliary Response Store Worker. QA and Production use separate Worker names and separate KV key prefixes. The KV namespace is provisioned only by an approved real Worker deploy; cf deploy --dry-run does not provision bindings.

Cloudflare Workers Free includes a KV allowance (verify the current plan in the account before enabling). The documented Free-tier ceiling is 100,000 reads/day, 1,000 writes/deletes/lists per day and 1 GB stored. Requests over the free allowance fail rather than triggering an automatic paid upgrade; monitor actual usage and keep the Worker on the Free plan. The data-cache adapter uses a one-day key TTL; tag markers use KV's default cache window, so cross-colo invalidation can take up to approximately 60 seconds to become visible. Do not promise immediate global invalidation.

Mandatory QA release gate: after the isolated QA Worker and its free KV namespace are approved and deployed:
1. Warm the managed legal, FAQ, plans and directory cache entries using synthetic QA data.
2. Update only a QA-managed record and invoke the same revalidateTag / revalidatePath code path used by the admin interface.
3. Verify the updated record appears on a second request and a separate Worker isolate within 60 seconds.
4. Confirm QA and Production key prefixes differ; inspect KV read/write/list usage and confirm the test stays within the Free quota.
5. Verify the Worker still returns private, no-store for session-bearing HTML and that no HTML response is stored in KV or Workers Cache.

If the free KV quota is exhausted, stop and resolve the adapter/error behavior rather than enabling a paid plan. KV's eventual consistency and quota must be reflected in the editor's expected publication propagation. No R2 or Durable Object resources are to be provisioned for this cache design.

### Workers Free CPU gate

Workers Free permits 100,000 requests/day but only 10 ms CPU per invocation. A request-count estimate alone is not production readiness. Measure representative public SSR routes, authenticated application routes, image transforms and the actual Cron handler on the real QA Worker; confirm no CPU-limit errors in logs and successful responses under the 10 ms cap. The current local Workerd preview does not prove that the Workers Free CPU budget is sufficient. If the application repeatedly exceeds 10 ms, stop the Cloudflare Free cutover and evaluate the no-payment Netlify Free fallback described in docs/runbooks/free-hosting-and-quotas.md; do not upgrade to Workers Paid.

## Domain and machine-ingress cutover

The production Worker has two distinct entry surfaces:

1. Public application hosts use Cloudflare **Worker Routes** over the zone's existing proxied DNS records:
   - `isbulkktc.com/*` — public production origin.
   - `www.isbulkktc.com/*` — same Worker; the app must issue a permanent redirect to the apex.
2. Server-to-server callbacks use the exact production workers.dev host:
   - `isbulkktc.muhammedali-kahraman.workers.dev`

This is deliberately route-based, not a Custom Domain attachment. The live zone already has proxied orange-cloud DNS for the apex A record and the `www` CNAME, and the Workers Routes API currently returns an empty route list. Cloudflare documents that a Worker Route runs on an existing proxied hostname; this lets the Worker serve the app without deleting/changing the Vercel origin DNS records during the initial cutover. It also avoids a Custom Domain conflict with the existing `www` CNAME. The app Worker handles the request itself; it must not forward public requests to Vercel.

The route patterns are declared in `cloudflare.config.ts` with `triggers.fetch()`, but are off by default. Only a trusted, reviewed Production deployment with `CLOUDFLARE_ENABLE_PUBLIC_ROUTES=true` creates the two exact routes. Do not set this on the audit branch, QA or Preview. Confirm the resulting routes through the Cloudflare Routes API and verify both point to Worker script `isbulkktc`. Preserve all existing DNS records. Removing the two Worker Routes returns traffic to the current proxied Vercel origin without DNS edits; since that origin currently returns HTTP 402, route removal is not a viable service rollback until Vercel has recovered. Prefer a Worker version rollback while keeping the route attached.

The production workers.dev host is **not a second public website**. `workersDev` is enabled, but `worker/index.ts` and `src/proxy.ts` fail closed and allow only exact POST requests to:
- `/api/email/acquisition-campaign` — Bearer-protected acquisition dispatch.
- `/api/email/engagement-digest` — Bearer-protected candidate campaign dispatch.
- `/api/email/resend-webhook` — Svix-signed Resend webhook.
- `/api/push/dispatch` — Bearer-protected Web Push dispatch.

Every other workers.dev path, method, page, API, asset, or unknown host is rejected with a private no-store 404. The worker entrypoint also returns 503 in Production if the expected ingress hostname binding is missing. QA's workers.dev preview remains the isolated full QA application and has no separate production ingress hostname.

**Do not attach `hooks.isbulkktc.com` as a Worker Custom Domain in this cutover.** The current `hooks` CNAME is DNS-only by design so GitHub/Resend machine calls bypass the zone's Bot Fight Mode. A read-only live API check confirms Bot Fight Mode is enabled. Cloudflare's Bot Fight Mode cannot be exempted with a custom WAF Skip rule; making `hooks` a proxied Custom Domain could challenge machine clients. Keep the existing hooks DNS record unchanged until all callers are migrated and verified against the restricted workers.dev host. Then update the Resend webhook destination and the candidate-job-announcements GitHub workflow to the workers.dev host; retain each endpoint's existing signature/Bearer and consent checks. Do not turn off Bot Fight Mode to make hooks work.

The daily `.github/workflows/candidate-job-announcements.yml` remains a separate GitHub Actions workflow. It must use the restricted workers.dev `/api/email/engagement-digest` endpoint when migrated. Keep its dedicated bearer secret and consent gate independent from the five-minute Worker cron. `CANDIDATE_JOB_ANNOUNCEMENTS_READY` is currently `false`; do not enable it until the consent schema, recipient RPC and unsubscribe behavior are verified against the correct İşBul database.

### MTA-STS is a separate mail-origin gate

`mta-sts.isbulkktc.com` currently has a DNS-only CNAME to the Vercel origin. The live `_mta-sts` TXT record (`v=STSv1; id=20261112000000`) and `_smtp._tls` TLS-RPT TXT record are present; do not describe them as missing. Do not treat MTA-STS like the callback ingress and do not bulk-move it. A Worker Route does not intercept its existing DNS-only hostname. Change it only after the actual policy response is tested over public HTTPS with mail-client-compatible requests and confirmed to receive HTTP 200 without a challenge. Keep MTA-STS `mode: testing` until reports justify enforcement; its `mx:` line must continue to match the live inbound MX host `receive-euw1.forge.rmta.net`. If Bot Fight Mode challenges compliant policy fetches, do not disable zonewide protection; resolve the origin/plan design before migrating this hostname.

Preserve all other mail DNS records: apex MX, SPF, DKIM, DMARC, `send`, `rsend`, `_mta-sts` and `_smtp._tls` TXT. The current `hooks` and `mta-sts` CNAMEs are DNS-only and must stay unchanged in the initial app-route cutover. Never bulk-replace zone records.

## Cutover order

1. Deploy the Production Worker app with cron disabled (`CLOUDFLARE_CRON_ENABLED` unset or `false`) and verify its deployed version and encrypted runtime bindings.
2. Verify the production workers.dev host returns 404 for `/`, `/login`, unlisted APIs and non-POST methods, while the four allowlisted POST endpoints reach their own existing authentication/signature checks. Update GitHub callback origins and the Resend webhook URL only after this verification; keep `hooks` DNS-only and unchanged.
3. After the Production Worker is READY and all QA/runtime gates pass, deploy from the trusted reviewed production branch with `CLOUDFLARE_ENABLE_PUBLIC_ROUTES=true` and `CLOUDFLARE_CRON_ENABLED=false`. The config creates exactly `isbulkktc.com/*` and `www.isbulkktc.com/*`; do not modify DNS records or attach Custom Domains. Verify the route list, apex, permanent `www` redirect, all locales, auth callbacks and public SSR. Keep `mta-sts` separate until its mail-client HTTPS test passes.
4. In the approved production cutover commit, remove the two Vercel Cron entries from `vercel.json`. Do not change `PUSH_DISPATCH_ORIGIN` to workers.dev at this stage: the GitHub fallback uses its separate `PUSH_CRON_SECRET`, whose value is not available in the current Cloudflare binding inventory. Keep the existing fallback origin unchanged during the short handoff; queued notification rows remain in the database.
5. Deploy the Production Worker with `CLOUDFLARE_CRON_ENABLED=true`. This creates the Cloudflare production five-minute schedule. The scheduled handler uses the already-verified shared `CRON_SECRET` binding. Verify exactly one trigger and its first successful scheduled execution, and confirm the durable push lease prevents a second scheduler from claiming an in-flight notification.
6. Immediately after the first successful Cloudflare Cron execution, set the GitHub repository variable `CLOUDFLARE_PUSH_CRON_ACTIVE=true` to skip the 10-minute GitHub push fallback. Do not direct that fallback to workers.dev unless its own `PUSH_CRON_SECRET` is securely bound and an authenticated 2xx dispatch is verified.
7. Keep `CLOUDFLARE_CRON_ENABLED` absent/false in every QA and preview build. Keep candidate-job announcements disabled until the separate consent release gate passes.

## Rollback

- To stop Cloudflare scheduled dispatch, deploy the production Worker with `CLOUDFLARE_CRON_ENABLED=false` (or unset). Verify the trigger is removed.
- Re-enable Vercel Cron only if Vercel is independently healthy, the Vercel deployment is serving traffic, and Cloudflare's trigger has been confirmed removed. Never enable both schedulers at the same time.
- If Vercel remains unavailable, do not claim a rollback to Vercel is viable; restore service through the Cloudflare route only after the Worker HTTP path is proven healthy.

## Security

- Cron secrets are encrypted Worker secrets, never public bindings or source literals.
- Never log bearer secrets, payloads, recipient addresses, or subscription endpoints.
- The scheduled handler calls the local Worker route handler; it must not make an outbound request to the public hostname.
- Treat any non-2xx route response as a failed scheduled execution and alert via Worker observability.
