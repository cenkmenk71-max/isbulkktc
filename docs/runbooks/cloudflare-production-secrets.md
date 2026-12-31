# Cloudflare Production Secrets — İşBul KKTC

## Current verified state — 2027-01-01

- Production Worker: `isbulkktc`
- QA Worker: `isbulkktc-qa`
- Production runtime secret bindings: **0** (verified through Cloudflare secrets list and Worker settings).
- QA runtime secret bindings: **0**.
- Production Worker source is still the 503 placeholder; workers.dev is disabled and no public Worker Routes are attached.
- No secret values belong in this document, GitHub, source files, command output or chat.

## Important Vercel API distinction

Do **not** copy values from the Vercel environment-variable *list* response. The list endpoint can return an encrypted envelope even when `decrypt=true`; the value is marked `decrypted:false`. In the 2027-01-01 audit, the service-role value from this endpoint decoded to a `{c,k,v}` wrapper and was not a usable Supabase API key. Any such envelope values previously added to Cloudflare were removed; Cloudflare now confirms zero runtime secrets.

The individual Vercel environment-variable getter returned `decrypted:true` for the seven Production encrypted variables listed below. A direct tool-mediated write of those plaintext credentials to Cloudflare was denied by a security control, and no workaround was attempted. Use the original provider/dashboard sources for the secure transfer described below.

## Required Production Worker secrets

Add these as **Secret** bindings to Worker `isbulkktc` only. Never copy Production secrets into QA.

| Binding name | Source / purpose | Required for |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | İşBul Production Supabase project `uwmhquvzbilbfzdrlxmb`; server-only service role credential | Protected server-side DB operations, admin flows, cron/webhook handlers |
| `CRON_SECRET` | Existing Vercel Production environment; shared bearer token used by Cloudflare's scheduled dispatch | Cloudflare 5-minute push and application-email cron |
| `RESEND_API_KEY` | Resend Production API key | Sending transactional and campaign email |
| `RESEND_WEBHOOK_SECRET` | Resend webhook signing-secret settings | Verify signed Resend webhook callbacks |
| `ENGAGEMENT_CRON_SECRET` | Vercel Production environment / existing candidate-engagement scheduler | Engagement digest machine-ingress endpoint |
| `MARKETING_CRON_SECRET` | Vercel Production environment / acquisition campaign scheduler | Acquisition campaign machine-ingress endpoint |

### Optional feature secrets

- `SUPPORT_AI_API_KEY`: enables the Support AI feature. Per `.env.example`, leaving it blank intentionally disables that feature; it is not required for the core site to boot.
- `GEMINI_API_KEY` / `GROQ_API_KEY`: optional CV/document AI providers. Source code documents Gemini → Groq → local-rules fallback, so the core application can boot without them; AI-assisted CV/document suggestions will be degraded to local rules.
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`: optional Web Push identity. If the matching pair is absent, `src/server/push/vapid.ts` returns no VAPID configuration and Push remains unavailable without breaking the rest of the app. Do not generate a replacement pair blindly because existing browser subscriptions are bound to the old public key.

### Additional provider / feature secrets not currently readable

- `GEMINI_API_KEY`: Vercel marks it `sensitive`; the API does not reveal the value. Obtain it from the correct Google AI project.
- `GROQ_API_KEY`: Vercel marks it `sensitive`; the API does not reveal the value. Obtain it from the correct Groq project.
- `PUSH_CRON_SECRET`: Vercel marks it `sensitive`. Cloudflare's own scheduled handler already uses the verified shared `CRON_SECRET`; this dedicated key is not required for Cloudflare's scheduled invocation. Do not route the GitHub fallback to workers.dev until a matching `PUSH_CRON_SECRET` is installed and tested.
- `ENGAGEMENT_MARKETING_CONSENT_READY`: legacy flag; repository runbook says not to enable. Do not add or enable it.

## Manual secure transfer

1. Open Cloudflare Dashboard → **Workers & Pages** → Worker **isbulkktc** → **Settings** → **Variables and Secrets**.
2. Add each required name above as type **Secret**, not a plaintext variable. Paste the value directly from its provider dashboard or a secure owner-held source; do not paste it into ChatGPT, GitHub or source code.
3. For Supabase, use only the İşBul Production project `uwmhquvzbilbfzdrlxmb`. Do not use any other project's service-role key. Verify the key with that exact project before enabling production DB traffic.
4. For Resend, preserve the current subscribed event set. If the webhook signing secret is rotated, update the Resend webhook and Worker secret in the same cutover window; do not change the webhook URL until the replacement Worker returns a signed QA 2xx.
5. Keep all QA credentials separate. QA currently lacks a permitted service-role source; never copy Production service-role credentials into QA.
6. Verify only the **binding names** in Cloudflare after saving; never export or log secret values.
7. Deploy application code only after the release gates and billing/usage review pass. The deploy script now always passes a mode-0600 temporary `--secrets-file`, including an empty `{}`, so the pinned `cf` CLI preserves existing Worker secret bindings that are omitted from the upload file.
8. Keep `CLOUDFLARE_ENABLE_PUBLIC_ROUTES` and `CLOUDFLARE_CRON_ENABLED` false for the first production code deploy. Add public routes and Cron only in their documented, separate cutover steps.

## Current release blockers

- The correct İşBul Supabase Production and QA project connections are not available through the current Supabase connector; the exact ref access attempts were denied. No database changes have been made.
- The plaintext secret write operation to Cloudflare was blocked by the security control. Manual owner transfer is required.
- Gemini/Groq and VAPID values require the original provider/source credentials.
- Cloudflare billing read access is missing; review R2, Durable Objects and Images usage/cost before the first real deploy.
- The production Worker remains a 503 placeholder; no production route, DNS, Resend webhook target or Cron schedule has been activated.

A successful CI run is not proof of live runtime credentials or production readiness.
