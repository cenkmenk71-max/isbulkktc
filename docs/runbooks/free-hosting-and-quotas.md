# İşBul KKTC - no-payment hosting and quota plan

Policy: all hosting, cache and automation work must remain on a $0 plan. Never enable auto-recharge, paid overages, subscriptions, R2, Durable Objects, or Workers Paid. If a free quota is exhausted, stop safely; do not let an account silently become billable.

## Current traffic evidence

A read-only Cloudflare GraphQL Analytics query covered 2026-12-26 through 2027-01-02 UTC:

- approximately 26,428 sample-adjusted requests across all content types (about 3,775/day);
- approximately 13,743 sample-adjusted HTML requests (about 1,963/day);
- approximately 402 MB of edge response bytes before sample adjustment.

The zone still routes traffic to the legacy origin; these figures are current zone traffic, not traffic served by a Cloudflare Worker. They are a baseline for capacity planning, not a guarantee of future demand. Static assets are configured to bypass Worker-first routing.

## Primary $0 design: Cloudflare Workers Free

- Worker request ceiling: 100,000 requests/day.
- CPU ceiling: 10 ms per invocation. This is the main unresolved risk for a Next.js SSR application.
- Workers KV Free allowance: 100,000 reads/day, 1,000 writes/deletes/lists per day and 1 GB storage.
- Cloudflare Images Free allowance: 5,000 unique transformations/month. Avoid increasing image variants unnecessarily.
- Use Workers Static Assets for immutable JS/CSS/icons/public files; the app already routes those paths around the Worker.
- Use the pinned @vinext/cloudflare 1.5.1 kvDataAdapter() for Next's explicit data cache only. Keep page/HTML caching disabled; next.config.ts intentionally emits private, no-store for application pages.
- Remove the R2/SQLite Durable Object Response Store. Do not create R2 buckets, Durable Objects, auxiliary cache Workers or CDN response-cache entrypoints.
- Set limits.cpuMs: 10 in the Worker config. A real QA Worker must pass SSR, authenticated routes, image transforms and Cron tests without CPU-limit exceptions before any production route cutover.

KV writes and cache entries are quota-limited. The data adapter uses a one-day cache-key TTL. Its tag markers can be read through the default KV cache for up to about 60 seconds, so distributed revalidation is not instantaneous. QA must verify cross-isolate content refresh within that window. If 1,000 daily writes or other free limits are exhausted, the workflow must fail safely and the team must investigate; never upgrade the plan.

## Free fallback if Cloudflare's 10 ms CPU limit is not sufficient: Netlify Free

Netlify Free currently offers 300 credits/month, no automatic recharge and no overage charge. When credits are exhausted, sites/projects are paused until the next monthly cycle. It supports the full Next.js application feature set through its OpenNext adapter, including App Router, SSR, ISR, Server Actions, React Server Components, streaming, route handlers, middleware and image optimization.

Current credit rates documented by Netlify include:
- 2 credits per 10,000 web requests;
- 20 credits per GB of bandwidth;
- 10 credits per GB-hour of function compute;
- 15 credits per production deploy.

Using only the current measured HTML request volume (~58.9k/month) as an illustration: request credits are about 12/month; the measured HTML transfer baseline is below 1 GB/month; compute credits depend strongly on function duration and memory, and production deploys cost 15 credits. This indicates Netlify Free may fit at current traffic, but it is not guaranteed. A credit cap pauses the site, so set usage alerts and test the actual Next.js build before choosing it. The repo is user-owned (not organization-owned), so Netlify's documented private GitHub repo support is applicable to a personal-account repo.

Netlify Free must not silently auto-upgrade or recharge. Do not connect a paid plan. Do not move DNS or deploy production before the owner explicitly approves the chosen free provider and the private account/project connection.

## Rejected options

- Render Free Web Services: sleep after 15 minutes without traffic, cold-start on the next request, and ephemeral local files. This is unsuitable as the primary host for a live employment platform that needs predictable auth/API/SSR response times.
- GitHub Pages: static hosting only; it cannot run this application's Next server actions, SSR, auth callbacks or API routes.
- Workers Paid / Netlify Pro / R2 / Durable Objects: excluded because the owner has ruled out platform payments.

## Release gates

1. Confirm the actual Cloudflare account plan without changing billing. The current connector cannot read billing (billing:read), so the account's subscription state is not assumed.
2. Keep QA and Production Supabase paused unless a specific QA window is approved; no DB restore is required for static compatibility checks.
3. Deploy the first real runtime only to an approved QA environment, with QA-only credentials, and measure 10 ms CPU behavior and free usage.
4. If Cloudflare Free fails CPU or KV reliability checks, prepare a Netlify Free compatibility test without attaching a custom domain or switching traffic.
5. No production DNS, Worker Route, Resend webhook, Cron or secret change until the selected free provider passes its full QA suite.
