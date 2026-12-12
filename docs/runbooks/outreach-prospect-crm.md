# Employer prospect CRM: security and operating rules

This CRM is separate from registered employer accounts and sales-lead records. Its migration creates the private schema only; it does not embed prospect names, contact details, uploaded document contents, file hashes, or vacancy data in the public repository.

## Data handling

- Import source documents and prospect records only through an approved private operational process.
- Keep the original source value, normalized matching value, source attribution, and verification status distinct.
- Treat recruitment/application contact details as purpose-limited contact information, never as marketing permission.
- Store source evidence and consent evidence separately. Do not put personal contact data or consent artifacts in source control, tests, CI logs, or public documentation.
- Do not infer missing contact details from external listings. Record external research separately with its own source and verification status.

## Marketing permission

- New contact permissions default to `not_established`.
- A contact is not campaign-eligible unless there is verifiable, affirmative, purpose- and channel-specific permission.
- Confirmation requires a dedicated `consent_evidence` source with a private artifact filename and SHA-256 digest, plus the exact consent wording/version, capture method, authenticated actor, timestamp, and matching digest reference.
- The SHA-256 digest proves artifact integrity only; it does not prove the artifact contains valid consent. An authorized reviewer must inspect the private artifact and record the result before setting `confirmed`. A `manual_note`, recruitment PDF, public listing, or free-form reference is never sufficient.
- The database trigger requires a dedicated, hash-identified consent artifact and an authenticated platform administrator with AAL2; row-level policies independently enforce the same administrator/AAL2 boundary.
- A withdrawal blocks future sends. Suppression checks must fail closed on errors.

## Access and rollout

- CRM tables use RLS and forced RLS. Authenticated writes are limited to platform administrators with AAL2.
- Source evidence is append-only. Original source contact values cannot be overwritten through the authenticated client.
- The legacy outreach composer is preview/self-test only. External sends must use the separately reviewed, consent-gated campaign pipeline.
- Do not apply the migration to production until CI, SQL review, and a separate production rollout approval are complete.
