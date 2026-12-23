# Runbook: Vercel + hosted Supabase production launch

This runbook targets `https://isbulkktc.com`. Local Supabase is for development
and tests only. Do not copy local keys, service-role keys, access tokens,
database passwords, or candidate/company data into chat, source control, or
client-visible environment variables.

## 1. Prepare isolated production services

1. Create a dedicated hosted Supabase production project. Do not reuse the local
   project or a preview/staging database.
2. Connect the GitHub repository to a Vercel project. Keep Preview and
   Production environment variables separate.
3. Add `isbulkktc.com` to the Vercel project and follow the current DNS records
   Vercel shows for the domain. Configure Cloudflare from those values; do not
   guess old IP/CNAME targets. Choose one canonical host and make the other
   host redirect to it.
4. Configure only these application environment variables in Vercel Production:
   - `NEXT_PUBLIC_SUPABASE_URL`: hosted project's URL.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: its publishable/anon client key.
   - `NEXT_PUBLIC_APP_URL`: `https://isbulkktc.com` (or the explicitly chosen
     canonical host).
5. Never set a Supabase `service_role`/secret key as `NEXT_PUBLIC_*`.
   The current Next.js server uses `SUPABASE_SERVICE_ROLE_KEY` only for
   protected server-side database and Edge Function operations. Configure it
   only as a protected Vercel Production environment variable; never read it in
   client components, serialize it into page props, or log it.
6. In Supabase Auth URL configuration, set the Site URL to the canonical HTTPS
   origin and allow `https://isbulkktc.com/auth/callback`. Add the canonical
   `www` callback only if `www` remains a supported host. Configure the actual
   Vercel Preview callback separately in a non-production Supabase project,
   not in Production.
7. Configure and test production email delivery and verification templates
   before inviting real users. Do not assume local Auth email delivery behaves
   like hosted Auth.
8. Configure bot protection. Enable Turnstile in Supabase → Authentication →
   Attack Protection and paste the **secret** of the Turnstile widget whose
   **site key** is set as `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel. The two
   must come from the same widget: a site key paired with another widget's
   secret makes every captcha-protected submit answer `captcha_failed`, which
   surfaces to the user as "the bot check could not be verified". Add
   `isbulkktc.com` to the widget's allowed hostnames.
9. Configure the social providers you intend to offer (see
   `docs/oauth-providers.md`). Each one needs its provider-console application,
   its client ID/secret pasted into Supabase → Authentication → Providers, and
   its name added to `AUTH_OAUTH_PROVIDERS` in Vercel. Finish the Supabase step
   first: advertising a provider before it is enabled only produces a button
   that fails at the provider.

After the first deploy, confirm all of the above from the deployed project:

```bash
SUPABASE_ACCESS_TOKEN=... NEXT_PUBLIC_TURNSTILE_SITE_KEY=... \
AUTH_OAUTH_PROVIDERS=google,linkedin_oidc npm run auth:verify
```

The check reads the hosted Auth configuration and then probes the live auth
endpoint with an invalid captcha token, so it reports the secret GoTrue actually
uses (the Management API read can lag a write). It fails on a captcha secret
GoTrue rejects, an advertised-but-disabled provider, a provider without a client
ID, or a production callback missing from the redirect allowlist. Run it after
any auth-console change; it is the only check that can see these settings,
because they live outside the repository.

To fix a rejected Turnstile secret, copy the widget's Secret Key from the
Cloudflare dashboard and let the script validate it before it is stored — it
refuses a secret Cloudflare does not recognise, so a broken widget cannot be
configured silently:

```bash
TURNSTILE_SECRET=... SUPABASE_ACCESS_TOKEN=... npm run auth:set-turnstile-secret
npm run auth:verify   # expect no ❌
```

While the secret is wrong, captcha blocks **every** auth request
(`captcha_failed`, `invalid-input-secret`), so nobody can sign in. Bot
protection that rejects everyone protects nothing; if the correct secret is not
at hand, take the service back up first and re-enable captcha afterwards:

```bash
SUPABASE_ACCESS_TOKEN=... node scripts/set-turnstile-secret.mjs --disable
```

## 2. Apply database migrations safely

The hosted project has two migration registries that must be reconciled
together:

- `public._applied_migrations (id text primary key, applied_at timestamptz)`
  is the legacy exact-filename deployment ledger used by the production
  runbook. Its `id` is the migration filename, for example
  `20261112120000_v4_anon_write_throttle_peer_scopes.sql`.
- `supabase_migrations.schema_migrations` is also present on Production and
  contains Supabase CLI version-history rows. Do not assume it is empty.

**Audit snapshot, 2026-12-18:** the custom ledger contained 64 exact filenames,
the GitHub `main` branch contained 149 migration files, and the Supabase CLI
history contained 136 version rows ending at `20261217201445`. Several files
have been renamed, reconciled under alternate version identifiers, or applied
out of band; therefore a filename missing from either ledger is not by itself
proof that its SQL is pending.

**Read-only follow-up audit, 2026-12-23:** `main` contained 154 migration
files, `public._applied_migrations` contained 69 exact filenames, and
`supabase_migrations.schema_migrations` contained 141 version/name rows. Of
the 85 repository filenames absent from the exact-filename ledger, 79 were
represented in Supabase CLI history by version or reconciled migration name.
Six files had no match in either history and were isolated for live
SQL-effect review. This is a registry audit, not a pending-migration list:
none of these six may be applied or marked applied until each file's schema
and data effects, dependencies, and deployment history are reviewed.

**Per-file classification from the 2026-12-23 read-only review**

| Migration file | Observed Production state | Classification / safe next action |
|---|---|---|
| `20261214103000_v4_admin_payment_console.sql` | Three functions from the older console exist; `admin_list_payment_review_queue()` does not. Current admin UI/tests explicitly do not call the retired review-queue RPC. | Superseded/partially represented. Do not re-run the whole file just to recreate the unused queue function. Keep current admin payment flows and privilege tests as the authority. |
| `20261215165000_v4_remove_suspended_company_member_contact_bypass.sql` | The targeted `companies_read_member_or_admin` policy is absent in Production. | Intended security effect is already present. Do not re-run a policy drop. |
| `20261216104936_job_image_intake_20261216.sql` | All 32 job slugs are present. 18 of 20 original placeholder company slugs remain; two source companies no longer use those slugs and the corresponding jobs are associated with current company records. | Data was renamed/reassigned after the source intake. Do not re-run: it could recreate duplicate/unverified placeholder companies. Preserve the current company/job associations and review the two renamed mappings separately. |
| `20261216121600_source_contact_review_followups.sql` | Some intended follow-up data is present, but the exact company rename/phone change is not present and several old internal-review strings remain in candidate-facing `application_instructions`. | Partially superseded/incomplete. PR #933 prepares exact-value-guarded content cleanup for three affected jobs. The company identity/phone update remains unperformed until its source attribution is re-confirmed. |
| `20261216150000_v4_defer_job_publication_until_per_listing_terms.sql` | Legacy `publish_approved_job(uuid)` has no execute privilege for anon, authenticated or service_role, and carries the retired-RPC comment. | Intended safety effect is already present. Keep the current admin-specific publication path; do not restore the retired RPC. |
| `20261216193000_archive_stale_current_jobs.sql` | All 10 targeted job IDs exist and have `status='expired'`; none is published. | Intended archive effect is already present. Do not re-run the archive update. |

The health job intentionally continues to warn about files absent from both
registries. That warning is now an operator review queue, not a command to
apply SQL or to repair history. PR #933's guarded correction is still a
review-only change until its CI passes and the Production migration is
explicitly authorized through the deployment runbook.


**Do not run `supabase db push` against Production.** The two histories do not
currently agree, and the migration set contains non-idempotent operations such
as unguarded `create trigger`, `create policy`, or `add constraint`.
A bulk push or blanket `migration repair` can re-run applied SQL or hide an
unapplied change. Use the CLI push only against an empty, throwaway database
(a development branch), where it is the intended way to build the schema from
scratch.

Apply migrations one at a time from a developer terminal where the connection
string and credentials stay local. Do not send personal access tokens or
database passwords to chat. `$DB_URL` below is the project's Postgres connection
string.

1. Confirm the target project. Compare the project ref you are about to use with
   the Production ref recorded out-of-band; stop if they differ.
2. Take the planned backup before applying anything.
3. Read both registries and classify every difference. Do not compute the
   pending set from the custom ledger alone:

   ```bash
   psql "$DB_URL" -Atc 'select id from public._applied_migrations order by id'
   supabase migration list --db-url "$DB_URL"
   ```

   For each repository file missing from a registry, verify its SQL effects in
   the live schema (`information_schema`, `pg_proc`, `pg_policies`, indexes,
   constraints and data changes). Classify it as pending, already applied under
   an alternate version/name, superseded, or intentionally removed. Only apply
   files proven pending after dependency order and production backup are
   confirmed. Record a history alias only after verifying the SQL has already
   run; never fabricate a record to silence drift.
### Application-delivery compatibility during rollout

The production Vercel app on `main` currently calls
`apply_to_job(uuid,text,boolean,uuid)`. The delivery migration must therefore
be an **expand** migration: it creates the five-argument RPC for the new app
and retains a four-argument compatibility wrapper that calls it with
`_allow_whatsapp_delivery = false`. Do not drop that wrapper while any old
Vercel instance may still be serving traffic. The two- and three-argument
CV-less overloads remain removed. This avoids breaking applications during a
database-first rollout and never silently opts an old client into WhatsApp.

After the database expansion is verified, deploy the matching Edge Function,
then the Vercel application. A later cleanup of the four-argument wrapper is
a separate contract migration and must wait until all old app deployments and
cached/server instances are retired.

4. Apply each pending file in filename (timestamp) order, in a transaction, so a
   failure rolls back cleanly and a dropped statement is visible as an error:

   ```bash
   psql "$DB_URL" --single-transaction -v ON_ERROR_STOP=1 \
     -f supabase/migrations/<timestamp>_<name>.sql
   ```

   Do not edit an already-applied file to make it re-runnable; add a new
   migration instead.
5. Only after the SQL transaction succeeded and its live schema/data
   effects were verified, update the Supabase CLI version history for the
   migration's 14-digit version, then record the exact filename in the legacy
   ledger. `migration repair` changes history only; it does not execute SQL:

   ```bash
   supabase migration repair <14-digit-version> --status applied --db-url "$DB_URL"
   psql "$DB_URL" -v ON_ERROR_STOP=1 \
     -c "insert into public._applied_migrations (id) values ('<timestamp>_<name>.sql')"
   ```

   Do not add a new standard-history version just because a matching filename
   is absent. If the migration's effect is already present under an alternate
   version/name, document the mapping and reconcile that history deliberately.
   Do not delete/revert an older version to make the list look tidy unless its
   SQL is proven not to be part of the production schema.

6. Verify the deployed schema matches the file you applied — query
   `information_schema`/`pg_proc` for the tables, functions, and policies it
   declares — then confirm both history views agree:

   ```bash
   supabase migration list --db-url "$DB_URL"
   ls supabase/migrations | sort > /tmp/files.txt
   psql "$DB_URL" -Atc 'select id from public._applied_migrations order by id' > /tmp/ledger.txt
   diff /tmp/files.txt /tmp/ledger.txt   # expect no output after full reconciliation
   ```

Never use `db reset` against a hosted project. Never write a ledger row before
its SQL has run: a forged row hides an unapplied migration and the next deploy
skips it. Do not run production migrations from this agent session until the
owner explicitly identifies and authorizes the target project.

## 3. Bootstrap the first administrator and enforce MFA

1. Deploy the application after the database migrations are applied.
2. Create the intended operator's account through the production registration
   flow and verify its email. Record the account UUID from the trusted Supabase
   dashboard.
3. Confirm the operator, account UUID and Production project ref out-of-band.
   In Supabase Dashboard SQL Editor, review
   [`../../supabase/operations/bootstrap-platform-admin.sql`](../../supabase/operations/bootstrap-platform-admin.sql),
   replace only its zero UUID placeholder with the verified account UUID and
   execute once. Record the operator, approval and timestamp in the
   organization-controlled audit location.
4. Sign in at `https://isbulkktc.com/admin/packages`, enroll a TOTP
   authenticator, and verify its six-digit code. Store recovery access in the
   organization's approved password manager; the application does not retain
   the TOTP secret.
5. Confirm non-admin and AAL1 sessions cannot view package management,
   company review data, or call admin RPCs. Confirm the MFA-verified admin can
   create a package, assign it to a verified company and see the resulting
   entitlement before enabling real job publication.

The SQL bootstrap script is intentionally one-time and refuses to run when an
admin already exists. It does not provide a public role-granting endpoint.
Additional administrator provisioning needs a separately reviewed, audited
operator process.

## 4. Configure application notification delivery

Application events are always written to the in-app feed. E-mail delivery and
direct CV delivery are separate worker paths and must be deployed with the
matching database schema.

1. Verify the sending domain in Resend and choose an owner-approved sender
   address. Configure these values in the **Vercel Production** environment:
   - `RESEND_API_KEY`
   - `RESEND_FROM_EMAIL`
   - `APP_URL=https://isbulkktc.com`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only; required by the Next.js server
     dispatcher and Supabase service client).

   There are two callers and both must be configured:

   - **Immediate application dispatch (Vercel):** the Next.js server forwards
     the Vercel Production `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and
     `APP_URL` to the Edge Function over authenticated server-to-server
     headers after a candidate submits an application.
   - **Scheduled retry dispatch (Supabase Cron):** Cron calls the Edge Function
     directly and does not send those Resend/app-origin headers. The worker
     therefore reads `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `APP_URL`
     from the Supabase Edge Function secrets as its fallback configuration.

   Keep the three values aligned in both secret stores. When rotating a Resend
   key or changing the sender/app origin, update Vercel Production and the
   Supabase Edge Function secrets together; otherwise immediate sends may work
   while scheduled retries fail (or the reverse). Never put either copy in
   source control, SQL literals, client variables or logs.

2. Create a dedicated random `NOTIFICATION_WORKER_TOKEN` (for example,
   `openssl rand -hex 32`). Configure it as a secret for the Supabase
   `send-application-notifications` Edge Function and store the exact same
   value in Supabase Vault as
   `application_notification_worker_token`. Supabase injects
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into the Edge Function
   runtime automatically. The Next.js Vercel `SUPABASE_SERVICE_ROLE_KEY`
   must remain server-only: never prefix it with `NEXT_PUBLIC_`, use it in
   client components, serialize it into page props, or log it.

   `NOTIFICATION_WORKER_TOKEN` authenticates Supabase Cron to the Edge
   Function. It is not the same as Vercel's `CRON_SECRET`, which authenticates
   Vercel Cron routes. The worker accepts the dedicated token and the
   server-to-server service-role bearer; do not remove either in-function
   authorization check.

3. Deploy the Edge Function from the same commit as the database and application
   release, using the project-pinned CLI:

   ```powershell
   npm exec -- supabase functions deploy send-application-notifications --project-ref <production-project-ref>
   ```

   The gateway's `verify_jwt` setting is disabled because the function performs
   its own exact bearer check. Do not expose the worker without that check.

4. In Supabase Database > Extensions, verify `pg_net` is installed in the
   `extensions` schema, with `pg_cron` and Vault enabled. `pg_net` is
   non-relocatable: if installed in `public`, do not drop/re-create it as an
   incidental deployment step. Inspect pending requests, response data and
   scheduled callers first; schema relocation requires a planned maintenance
   procedure.

   Store these values in Vault (never literal secrets in SQL):
   - `application_notification_function_url`: the production Edge Function URL
   - `application_notification_apikey`: the project's publishable API key
   - `application_notification_worker_token`: the same dedicated token as
     the Edge Function's `NOTIFICATION_WORKER_TOKEN`

5. Confirm there is exactly one active `send-application-notifications` Cron
   job. If it is absent, create it in the SQL Editor. The schedule reads all
   credentials from Vault:

   ```sql
   select cron.schedule(
     'send-application-notifications',
     '* * * * *',
     $job$
     select net.http_post(
       url := (
         select decrypted_secret
         from vault.decrypted_secrets
         where name = 'application_notification_function_url'
       ),
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'apikey', (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'application_notification_apikey'
         ),
         'Authorization', 'Bearer ' || (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'application_notification_worker_token'
         )
       ),
       body := '{"_batch_size":20}'::jsonb
     );
     $job$
   );
   ```

   Do not create a duplicate schedule if the existing job is already active.
   Inspect `cron.job` and `cron.job_run_details` after deployment.

6. Verify the deployed worker's response contract includes the fields used by
   the current Next.js dispatcher (`direct_*` and `whatsapp_*`). The Edge
   Function must be on the same release as the database RPCs; an older worker
   may return HTTP 200 for the old queue while never processing direct CV
   outboxes.

7. Run a synthetic application using a test candidate and a test employer
   recipient. Require a matching outbox row, a successful worker claim, a
   Resend message ID, and a signed Resend delivery webhook before reporting
   `delivered`. A Cron HTTP 200 with `claimed: 0` means only that the worker
   ran and found no eligible work; it does not prove a specific employer
   received a message. The in-app feed remains available if e-mail delivery is
   unavailable.

The worker uses bounded retry/backoff and a stable outbox idempotency key.
Resend API acceptance is not proof of inbox delivery; only the signed provider
webhook can advance the application delivery state to `delivered`. Do not
reset exhausted outbox records without first inspecting their provider response,
destination, and retry history.

To pause the schedule, find its job ID in `cron.job` and run
`select cron.unschedule(<job-id>);`. Do not delete queued notification records.

## 5. Configure authentication and account email

`supabase/config.toml` describes the local stack only. Reproduce these settings
in the hosted project's Auth dashboard; a local `config.toml` change does not
reach production.

1. In Auth > Providers, keep Email enabled and turn on **Confirm email**. The
   local stack already requires a verified mailbox before sign-in, and the
   sign-in action expects the resulting `email_not_confirmed` code.
2. Set **Minimum password length** to 10 to match `updatePasswordSchema` and
   `signUpSchema` (`src/features/identity/schemas.ts`). Leave character-class
   rules off; prefer Supabase's **leaked password protection** (HaveIBeenPwned)
   instead. Note the local config does not emulate it, and the hosted project
   currently runs it off (`password_hibp_enabled = false`), so this is a
   dashboard-only toggle today.
3. Under Auth > Rate Limits, set the email send limit to a production-appropriate
   value. The local stack uses 30/hour as a development default; the hosted
   free plan's own limits apply on top and may be lower.
4. Under Auth > Email Templates, replace each built-in template with the
   repository versions in `supabase/templates/` (`confirmation.html`,
   `recovery.html`, `reauthentication.html`, `password-changed.html`). Copy the
   HTML and subject from those files, and confirm the `{{ .ConfirmationURL }}`,
   `{{ .Token }}`, `{{ .Email }}`, and `{{ .SiteURL }}` variables survive the
   paste.
5. Configure custom SMTP so sign-up, recovery, and password-changed mail is not
   limited by Supabase's shared sender. Resend works here: use the verified
   sending domain and an SMTP credential, and never put the API key in a
   `NEXT_PUBLIC_*` variable.
6. Walk the full lifecycle once with a synthetic account on a non-production
   project: register, confirm, sign in, request a reset, set a new password,
   confirm the password-changed notice arrives, and verify the old password no
   longer works. Then repeat the sign-in and reset checks on the live domain.

Password recovery is enabled in the application; the `/forgot-password` page
renders a working form. Do not reintroduce a placeholder that hides the form
while SMTP is unconfigured — an unconfigured sender should fail loudly in the
reset action, not silently disable the feature.

## 6. Production release checks

- Confirm the Vercel Production deployment uses the correct domain and
  Production environment variables, not Preview/local values.
- Confirm HTTPS, canonical URLs, sitemap/robots, email verification callback,
  login/logout and password recovery on the live domain.
- Confirm migrations are current; run authorization tests against a dedicated
  hosted staging project before production when one is available.
- Confirm the package catalog contains only owner-approved entitlements.
  Package names, job limits, durations and assignment periods must be supplied
  by the product owner; this repository intentionally seeds none.
- Keep real job publication closed until verified company review, package
  assignment, admin MFA, application flow, rate limits, monitoring, backup and
  restore gates are operationally accepted.
- Do not describe a successful local `test:db` as a production database test.
