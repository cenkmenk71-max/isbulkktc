# Plan: Candidate Application Flow — CV Registration Fix + Auth Panel Separation

## Goal
A CV uploaded to the candidate profile must become an attachable resume; "başvuruyu gönder" must store data and notify; employer must receive/view/download it; employer vs candidate sign-in/sign-up panels must be clearly separated.

## Location
`D:\isbulkktc` — Next.js 16 App Router + TypeScript + next-intl + Supabase.

## Verified current state
### Works already (do not redo)
- `/[locale]/jobs/[slug]` → `JobApplicationForm` only for `publication_source='platform'` jobs.
- Unauthenticated CTA links already to `/login` and `/register` (`job-application-form.tsx:46-47`).
- `applyToJob` → `apply_to_job` RPC: validates active user + `candidate_profiles`, published/unexpired/verified company job, unique `(job_id,candidate_id)`, optional contact-email share (requires confirmed email); inserts `public.applications` (incl. `resume_id`), `application_events` ('submitted'), `audit_logs`; enqueues notifications to candidate + all active company members (owner/recruiter).
- `apply_to_job` accepts optional `_resume_id`; validates resume ownership + `status='parsed'`.
- `public.applications.resume_id` column exists.
- CV download route `src/app/api/resumes/[id]/download/route.ts` exists (bucket `private-resumes`; auth: owner OR active company member owner/recruiter of job's company; `Cache-Control: no-store`).
- Company application detail already renders CV download link via `getApplicationResume` DAL.
- Cron in `vercel.json` for `/api/push/dispatch` (08:00) and `/api/cron/send-application-notifications` (09:00) daily; route handler exists and works (secret + service key → edge function → Resend).

### Confirmed defects
1. **"kayıtlı CVniz yok"**: profile CV import is parse-only (`importResumeFile` returns a draft, no storage upload, no `resumes` row). `saveCandidateProfile` deliberately does not persist CV. `registerResume` DAL exists but is only called by a test.
   - Blocker chain: `resumes.status` default = `'uploaded'` (migration:13); `create_resume` does not set status; `update_resume_status` is `service_role`-only and never called; `apply_to_job` requires `status='parsed'`; `private-resumes` bucket has NO storage policy → direct upload denied 42501 (pgTAP `identity_companies_rls.test.sql:567-573`).
2. Auth panels not separated: single `/login`/`/register` with `AccountAudiencePicker` defaulting to `candidate`; users mix employer/candidate.
3. Notification cadence: once daily; not near-real-time.

## Design decisions (resolved)
| Decision | Value | Rationale |
|---|---|---|
| CV storage policy | `INSERT` into `private-resumes` for `authenticated` under path `<userId>/...` only | Secure, candidate owns prefix; matches `create_resume` path check |
| CV registration action | Upload PDF → `create_resume` RPC → `update_resume_status('parsed')` via service client (ownership-checked in action) | Makes resume attachable; keeps `apply_to_job` `'parsed'` validation intact |
| Auth separation | Explicit audience gate on `/login`/`/register` (two cards, forced choice, no default); keep `?audience=` deep links; redirect respects chosen audience | Prevents employer/candidate mix-up |
| Notification cadence | Per-minute cron for `/api/cron/send-application-notifications` | Near-real-time employer/candidate alerts |

## Tasks
### 1. Storage + CV registration
- New migration `supabase/migrations/YYYYMMDDHHMMSS_v4_resume_storage_upload_policy.sql`: storage policy `INSERT` on `private-resumes`, `authenticated`, `bucket_id='private-resumes' AND name LIKE (auth.uid()::text || '/%')`. Do not edit applied migrations.
- Server action `registerCandidateResume(formData)` in `src/features/candidates/actions.ts`: `getCurrentUser()` (active required); validate PDF ≤25MB via `createResumeSchema`; upload bytes to `private-resumes/<user.id>/<originalFilename>` via service client; call `registerResume` DAL → `create_resume`; **verify `resume.candidate_id === user.id` before** calling `update_resume_status(resumeId, 'parsed')` via `createSupabaseServiceClient()`; return `{resumeId, originalFilename}`.
- Candidate profile UI `candidate-profile-form.tsx`: after successful import/save, show "Bu CV'yi başvurularımda kullan" → `registerCandidateResume`; on success show filename + pre-select as default.
- Apply form `job-application-form.tsx`: keep `status==='parsed'` filter; pre-select registered default resume if present.

### 2. Auth panel separation
- `src/app/[locale]/(auth)/login/page.tsx`, `register/page.tsx`, `src/components/layout/account-audience-picker.tsx`: replace toggle with explicit audience gate (two cards "Aday olarak giriş/kayıt" vs "İşveren olarak giriş/kayıt"); remove `accountAudienceSchema.catch("candidate")` default; keep `?audience=` deep-link support; redirect respects chosen audience (employer override only when active `company_members` exists).

### 3. Notification cadence
- `vercel.json`: add per-minute cron entry for `/api/cron/send-application-notifications`. Ensure `NOTIFICATION_CRON_SECRET`, `RESEND_API_KEY` set in deployment env. Flag: Vercel Hobby cron max is once/day — if on Hobby, emails delayed up to 24h (document, do not mark broken).

### 4. Tests
- Unit: `registerCandidateResume` (unauthorized/inactive/invalid file/success → attachable row); `applyToJob` (resume attach + success; duplicate 23505; unauthorized; invalid profile); `job-application-form` (resume select when parsed resumes exist; empty card when none); auth gate (choice required; correct redirect).
- E2E: candidate register → confirm → profile → import CV → register as resume → apply → success → dashboard; employer login → dashboard → detail → candidate name/cover letter/CV download link → download CV → status change → candidate notified.
- pgTAP: `create_resume` creates row; candidate registers only own resume; `update_resume_status('parsed')` makes attachable; `apply_to_job` with `_resume_id` validates ownership + `status='parsed'`; notification enqueued to candidate + company members on submit; status-change notification to candidate; **update storage-insert 42501 assertion** (`identity_companies_rls.test.sql:567-573`) for owned-prefix allow.

### 5. Verification (per AGENTS.md, in order)
- `bun run lint`
- `bun run typecheck`
- `bun run check:frontend-source`
- `bun run test:unit`
- `bun run test:integration`
- `bun run build` (`NEXT_DIST_DIR=.next-<name>` to keep tree clean)
- `bun run test:e2e` (Playwright shards against `.next/standalone/server.js`)
- `bun run test:db` (pgTAP; needs local Supabase via Docker — report if unavailable, do not mark as passing)

## Where data goes / who gets it / channels
On successful "başvuruyu gönder":
- **Stored:** `public.applications` (`job_id`, `candidate_id`, `cover_letter`, `resume_id`, `status='submitted'`, `created_at`); `application_events` ('submitted'); `audit_logs` ('application.submitted'); optionally `application_contact_shares` (candidate email only if `shareContactEmail` + email confirmed).
- **Candidate notified:** in-app `notifications` row + email outbox (`notification_email_outbox`, sent via Resend by `send-application-notifications` edge function/cron) + push (VAPID `/api/push/dispatch` if subscribed).
- **Employer notified:** every active company member with role `owner`/`recruiter` gets same in-app + email + push.
- **Employer views:** `/company/dashboard/applications/[id]` shows candidate name, shared contact email, cover letter, CV download link to `/api/resumes/[id]/download` (auth: resume owner OR active company member owner/recruiter of job's company).
- **Channels:** in-app, email (Resend), push (VAPID). No SMS.

## Open risks / out of scope
- Real Supabase stack for pgTAP requires Docker; report if unavailable.
- Vercel Hobby cron frequency limit (once/day) — per-minute cron may not run on Hobby plan; document delay, do not mark broken.
- SMS notifications out of scope. Source-site (imported) jobs remain externally linked.

## Acceptance criteria (definition of done)
1. Candidate uploads CV in profile, registers it as a resume, sees it listed/attachable when applying — "kayıtlı CVniz yok" no longer appears after registration.
2. Employer and candidate sign-in/sign-up present a clear audience choice; users cannot accidentally enter the wrong panel.
3. Submitting an application stores `cover_letter` + optional `resume_id` in `public.applications`, enqueues in-app + email + push notifications to candidate and all active company members (owner/recruiter).
4. Employer opens application detail, views cover letter/shared email, downloads attached CV via `/api/resumes/[id]/download`; status changes notify candidate.
5. `bun run lint`, `bun run typecheck`, `bun run build`, relevant unit/E2E tests pass; pgTAP passes if Docker available.
