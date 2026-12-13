# Employer prospect CRM: security and operating rules

This CRM is separate from registered employer accounts and sales-lead records. Its migration creates the private schema only; it does not embed prospect names, contact details, uploaded document contents, file hashes, or vacancy data in the public repository.

## Data handling

- Import source documents and prospect records only through an approved private operational process.
- Keep the original source value, normalized matching value, source attribution, and verification status distinct.
- Store a canonical HTTPS `source_url` for every `official_site` and `public_post`; keep the human-readable `source_label` separate. Each contact and vacancy must reference its supporting source, and the admin surface must display that link beside the fact.
- Uploaded PDFs use the immutable filename/hash/page reference. Consent evidence must never expose a public URL.
- Treat recruitment/application contact details as purpose-limited contact information, never as marketing permission.
- Store source evidence and consent evidence separately. Do not put personal contact data or consent artifacts in source control, tests, CI logs, or public documentation.
- Do not infer missing contact details from external listings. Record external research separately with its own source and verification status.

## Marketing permission

- New contact permissions default to `not_established`.
- A contact is not campaign-eligible unless there is verifiable, affirmative, purpose- and channel-specific permission. Email contacts support email permission; phone contacts hold separate phone-call and SMS permissions; website contacts are not eligible messaging channels.
- Confirmation requires a dedicated `consent_evidence` source with a private artifact filename and SHA-256 digest, plus the exact consent wording/version, capture method, authenticated actor, timestamp, and matching digest reference.
- The SHA-256 digest proves artifact integrity only; it does not prove the artifact contains valid consent. Review timestamps are database-generated, future-dated consent is rejected, and a rejected evidence snapshot cannot be approved later; a corrected consent requires a new evidence artifact and fresh review. A second platform administrator, different from the capture actor, must inspect the private artifact and append an `approved` review record before setting `confirmed`. The database enforces AAL2, distinct actors, matching source/digest, and append-only review history. A `manual_note`, recruitment PDF, public listing, or free-form reference is never sufficient.
- The database trigger requires a dedicated, hash-identified consent artifact and an authenticated platform administrator with AAL2; row-level policies independently enforce the same administrator/AAL2 boundary.
- A withdrawal blocks future sends. The database timestamps withdrawals itself and makes the withdrawal sticky; re-consent must use a different evidence source and digest captured strictly after the withdrawal, then pass a fresh independent review. An old approval cannot be replayed. Suppression checks must fail closed on errors.

## Independent review and current storage boundary

- The migration records second-person review attestations in `outreach_consent_reviews`; the table is append-only for authenticated clients and requires platform-admin AAL2.
- The review row is a human attestation, not automated content validation. The reviewer must inspect the original artifact through an approved private channel and verify the consent wording, scope, identity, date, and withdrawal terms.
- No dedicated Storage bucket, upload/download policy, signed URL, malware scanning, quarantine, quota, or retention workflow is enabled for these artifacts. Do not mark any permission `confirmed` until a private artifact can be safely retrieved and independently reviewed under an approved process.

## Access and rollout

- CRM tables use RLS and forced RLS. Authenticated writes are limited to platform administrators with AAL2.
- Source evidence is append-only. Original source contact values cannot be overwritten through the authenticated client.
- Public source URLs are HTTPS-only, bounded, and credential-free. Consent-evidence records cannot contain public URLs.
- The legacy outreach composer is preview/self-test only. External sends must use the separately reviewed, consent-gated campaign pipeline.
- Do not apply the migration to production until CI, SQL review, and a separate production rollout approval are complete.
