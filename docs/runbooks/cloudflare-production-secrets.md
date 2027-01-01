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

## Current release blockers

- The correct İşBul Supabase Production and QA project connections are not available through the current Supabase connector; the exact ref access attempts were denied. No database changes have been made.
- The plaintext secret write operation to Cloudflare was blocked by the security control. Manual owner transfer is required.
- Gemini/Groq and VAPID values require the original provider/source credentials.
- Cloudflare billing read access is missing; review R2, Durable Objects and Images usage/cost before the first real deploy.
- The production Worker remains a 503 placeholder; no production route, DNS, Resend webhook target or Cron schedule has been activated.

A successful CI run is not proof of live runtime credentials or production readiness.
