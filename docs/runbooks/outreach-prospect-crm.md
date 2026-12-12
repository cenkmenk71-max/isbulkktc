# Employer prospect CRM: source and permission rules

This CRM is separate from registered employer accounts (\`companies\`) and from quote-request sales leads (\`sales_leads\`).

## Source of truth

The first import is based only on the user's current PDF, \`güncel aday arayan firmalar.pdf\`, SHA-256:

\`475a11add78ae1466c0e6c4cfb53a629468446a38903e827abfd925058bb1f8f\`

Every imported fact links to the PDF page number. \`value_original\` preserves the exact phone/email text shown in the PDF; \`normalized_value\` is for matching only. External research must be stored as a separate source and must never overwrite the PDF-sourced value.

## Initial import

- Narin Eatery — PDF pages 1, 2 and 9; phone \`0548 895 30 33\`.
- Luna Chicken — page 3; phone \`0555 027 31 31\`; Komi.
- MADO Lefkoşa Dereboyu — page 4; package-service employee; no contact number/email is visible.
- PideCY — page 5; phone \`+90 548 877 4141\`; four listed positions.
- Taşkın Homes — page 6; maintenance/repair vacancy text is truncated; no contact number/email is visible.
- Kıbrıs Türk İnşaat Kooperatifi (KTI-KOOP) — page 7; \`info@kti-koop.com\`; secretary; deadline text exactly \`22 Aralık 2026, 17:00\`. The source does not state a timezone, so no UTC timestamp is inferred.
- Anonymous employer — page 8; unnamed women's clothing store in Lefkoşa Dereboyu. \`0533 887 00 99\` is attributed to intermediary/source \`Münhal Kıbrıs\`, not the employer.

Pages 1 and 2 repeat the Narin Eatery detail; page 9 carries a separate cashier/pre-sales vacancy for the same company. The original source rows remain separate so that the duplicate and the later role can be traced.

## Operational rules

1. Imported vacancies always start at \`needs_verification\`; the PDF alone does not prove that a vacancy is still open.
2. Recruitment/application contact details are not marketing permission.
3. Every imported contact starts with \`permission_status = not_established\`. No PDF record is inserted into \`sales_leads\`.
4. The legacy manual outreach composer is preview/self-test only. A test message is allowed solely to the signed-in platform administrator's verified mailbox, under AAL2, after a server-role suppression lookup. Bulk sending is disabled.
5. External campaigns may only use the consent-gated acquisition worker, which reads from the service-role-only \`list_marketing_recipients\` RPC.
6. Never populate an absent source contact from a web listing. External discoveries must be stored as separate source-backed research records and reviewed before becoming primary contacts.
