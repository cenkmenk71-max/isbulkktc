# Cloudflare Production Secrets — İşBul KKTC

## Current verified state — 2027-01-02

- Production Worker: `isbulkktc`
- QA Worker: `isbulkktc-qa`
- Production runtime secret bindings: **0** (verified through Cloudflare secrets list and Worker settings).
- QA runtime secret bindings: **0**.
- Production Worker source is still the 503 placeholder; workers.dev is disabled and no public Worker Routes are attached.
- No secret values belong in this document, GitHub, source files, command output or chat.

- Read-only Workers Builds API verification on 2027-01-02 confirms both Worker build configurations currently watch `infra/cloudflare-vinext-staging-20261228`, with Previews disabled. Production build variables identify `BUILD_ENVIRONMENT=production`, `APP_URL=https://isbulkktc.com`, and the exact Production Supabase URL `https://uwmhquvzbilbfzdrlxmb.supabase.co`; its deploy command remains forced to `CF_DRY_RUN=1`. QA build variables identify `BUILD_ENVIRONMENT=staging`, the isolated QA workers.dev APP_URL, and `https://ihvbtzadkvchgafzaoqm.supabase.co`; its deploy command is an explicit echo-only gate. These are build-time settings, not live runtime bindings.

### Required Production build-secret parity gate (not yet satisfied)

The current real-deploy guard `scripts/cloudflare/validate-production-secrets.sh` requires the deployment process to receive all of:
`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `ENGAGEMENT_CRON_SECRET`,
`MARKETING_CRON_SECRET`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, and the non-secret
`RESEND_FROM_EMAIL`. The Worker config declares encrypted runtime secret bindings
only when those values are present in the build/deploy process environment, and
`scripts/cloudflare/deploy.sh` forwards the available allowlisted values to the Worker.

The read-only Production Workers Builds environment-variable inventory currently
has `CRON_SECRET`, `ENGAGEMENT_CRON_SECRET`, `MARKETING_CRON_SECRET` and
`RESEND_WEBHOOK_SECRET`, but it does **not** have `SUPABASE_SERVICE_ROLE_KEY`
or `RESEND_API_KEY`. It has `RESEND_FROM_EMAIL` marked as a secret although the
runbook and config classify it as non-secret public sender configuration; correct
that type classification at the final reviewed environment setup, without
printing or changing its value now.

Therefore a real Production deploy must currently fail its preflight even if
the public Supabase URL/anon key and Cron secrets are present. Do not remove
these checks or add placeholder values. At the final key-transfer stage, choose
one explicit secure source-of-truth for the deploy process:

- configure the exact missing Production values as **secret** Build environment
  variables on the Production Worker Build before its trusted `main` build; or
- run the pinned build/deploy from an owner-controlled protected terminal that
  receives the approved values directly from the original providers without
  writing plaintext files or logging values.

Whichever route is selected, verify the deployment process receives every
preflight-required name, the resulting Worker has the corresponding secret
bindings, and the binding list confirms names only. Never place Production
service-role or Resend credentials into QA, Preview, GitHub Actions logs,
source, ordinary text variables or chat. The current production deploy
command remains `CF_DRY_RUN=1`; no values or settings were changed as part
of this finding.
- Do not switch the Production Worker Builds branch to `main` or remove its dry-run guard until the reviewed code is merged and all release approvals are complete. At that point, update the production branch deliberately as a separate release step; keep QA's deployment gate in place until real QA Worker tests are approved.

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

## Preferred bulk import — no secret is sent to ChatGPT or committed to Git

The repository includes `scripts/cloudflare/import-production-secrets.mjs`. It targets only the fixed Cloudflare account and Worker `isbulkktc`; it cannot target QA or another Worker. It allowlists the runtime secret names, requires the Production Supabase URL to equal `https://uwmhquvzbilbfzdrlxmb.supabase.co`, checks legacy JWT service-role claims/project ref when present, validates the Resend key formats, refuses partial VAPID pairs, and prints binding names only. It never writes the supplied secret values to a file in `--from-process` mode.

### One-time, no-file flow (recommended)

Requirements:
- Vercel CLI logged in to the İşBul team and project.
- A Cloudflare API token scoped only to the İşBul Cloudflare account with **Workers Scripts: Read** and **Workers Scripts: Edit**. Do not create a Global API Key. Revoke this short-lived token after the transfer.
- Run the commands in a trusted local terminal or private Codespace. Do not paste any key/token into ChatGPT, commit it, or put it in terminal command history.

1. From the repository root, confirm the Vercel CLI is linked to project `prj_oEsui6Gj9lPd2ufmoR5S0e9dbCTf`.
2. Run the default **dry-run** first. Vercel streams the Production environment into the process; no `.env` file is created:

   ```powershell
   vercel env run --environment=production --project prj_oEsui6Gj9lPd2ufmoR5S0e9dbCTf -- node scripts/cloudflare/import-production-secrets.mjs --from-process
   ```

3. Review the printed binding **names only**. If required values are missing, do not continue. Obtain only those values from their original provider/owner source. Vercel's `sensitive` Gemini/Groq/PUSH values may not be exportable; the script treats AI and dedicated fallback keys as optional. Core required values are not optional.
4. Enter the short-lived Cloudflare API token through a hidden PowerShell prompt and run the actual bulk write:

   ```powershell
   $secure = Read-Host "Cloudflare scoped API token" -AsSecureString
   $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
   try {
     $env:CLOUDFLARE_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
     vercel env run --environment=production --project prj_oEsui6Gj9lPd2ufmoR5S0e9dbCTf -- node scripts/cloudflare/import-production-secrets.mjs --from-process --apply
   } finally {
     Remove-Item Env:\CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
   }
   ```

5. The script checks access to the exact Worker, performs one Cloudflare bulk secrets API request and verifies returned **binding names only**. The API preserves secret names omitted from the allowlist. It prints no value. Revoke the temporary Cloudflare API token afterwards.

The dry-run is read-only. The `--apply` step changes only Worker secret bindings and creates a Cloudflare Worker version for the existing placeholder script; it does not upload application code, attach a route, change DNS, modify Supabase, or change the Resend webhook. The live Worker currently has no public route/workers.dev exposure, but the write is still a production configuration change and must be run only by the owner after reviewing the dry-run.

### Fallback: Cloudflare Dashboard

Open Cloudflare Dashboard → **Workers & Pages** → Worker **isbulkktc** → **Settings** → **Variables and Secrets**. Add each required binding using type **Secret**. Never add secret values as plain text variables. Verify only binding names after saving.

### Keep variable types and environments correct

- `SUPABASE_SERVICE_ROLE_KEY`, Cron keys, Resend API/signing keys, support/AI provider private keys and `VAPID_PRIVATE_KEY` are Secret bindings.
- `RESEND_FROM_EMAIL`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and the public anon/publishable key are non-secret variables/build settings; do not send them through the Secret importer.
- The VAPID public and private keys must be a matching pair. Never generate a replacement pair blindly because existing browser subscriptions are bound to the old public key.
- Use only İşBul Production Supabase ref `uwmhquvzbilbfzdrlxmb`. Never transfer the Production service-role key to QA.
- Preserve the current Resend webhook event subscriptions. Do not change the webhook URL or rotate its signing secret until the replacement Worker passes a signed QA delivery and the coordinated cutover is approved.
- Keep `CLOUDFLARE_ENABLE_PUBLIC_ROUTES` and `CLOUDFLARE_CRON_ENABLED` false for the first production code deploy. Public routes and Cron remain separate, gated cutovers.

## Current release blockers — 2027-01-02

- Supabase management access to the exact İşBul projects is confirmed. Both Production (`uwmhquvzbilbfzdrlxmb`) and QA (`ihvbtzadkvchgafzaoqm`) currently report `INACTIVE`. QA's additive push-dispatch lease migration (`20270101234840`) was applied and verified before QA was paused again; row counts were unchanged. Production remains paused and untouched: no Production SQL, migrations, Auth, Storage or data operation was performed.
- QA database access is not a prerequisite for the code/CI audit. Restore only the QA project when the next isolated integration test is ready, then pause it immediately after verification. Do not restore Production as part of the runtime migration without a separate owner-approved data/availability plan.
- The owner has confirmed that Vercel's payment-related deployment block is the reason for leaving Vercel. Treat Vercel as the unavailable legacy compute origin; do not spend time unblocking, paying for, upgrading or redeploying it. Its GitHub `Vercel` status (`Account is blocked`) is an expected legacy-provider failure, not a Cloudflare runtime validation.
- The connected Cloudflare management path cannot write plaintext secret values from this chat session. No workaround was attempted. The owner-controlled local import/dashboard procedure above remains deferred to the final key-transfer stage; do not transfer any credentials now.
- Gemini/Groq provider credentials remain unavailable from the source environment because those values are marked sensitive. VAPID is optional for the core site; preserve any existing matching pair and do not generate a replacement blindly.
- Cloudflare billing read access is missing. The proposed Free-tier Worker design removes R2 and Durable Objects and uses only the Workers Free runtime, a KV data-cache binding and Cloudflare Images. Confirm the actual account is on the Free plan and its 100k/day request, 10ms CPU, 100k/day KV reads, 1k/day KV writes and 5k/month Images limits before an approved QA deploy. Do not subscribe to R2, Workers Paid or any other paid product.
- Live Cloudflare API verification on 2027-01-02 confirms both Workers still serve placeholder code, both have no runtime bindings, workers.dev is disabled, and no application routes/domains are attached. No production route, DNS record, Resend webhook target or Cron schedule has been activated.

A successful CI run is not proof of live runtime credentials or production readiness.

## Build environment isolation

Every Cloudflare Worker build runs `scripts/cloudflare/validate-build-environment.mjs` before tool installation or compilation.

- A Production build must resolve exactly to the Production Supabase project and `https://isbulkktc.com` for both application URL values.
- A remote QA build must resolve exactly to the QA Supabase project and QA workers.dev host. It rejects Production runtime secrets (service-role, Resend, Cron, VAPID private key, AI provider and Meta WhatsApp credentials).
- The only exception is the CI-only local Worker audit. It requires the explicit `ISBULKKTC_CLOUDFLARE_AUDIT=1` flag, the local Supabase API at `127.0.0.1:54321`, and the local Worker preview at `127.0.0.1:4173`. Its allowlist is restricted to that local Supabase service key and freshly generated push test credentials. Provider secrets are always rejected.
- The guard is covered by `scripts/cloudflare/validate-build-environment.test.mjs` and is also run directly in the Cloudflare audit workflow.

This check is not a substitute for Production secret validation. `validate-production-secrets.sh` and the owner-controlled final secret inventory remain required before any Production deploy.
