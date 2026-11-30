# Video Recording

Playwright CLI video capture records browser automation as WebM. Its optional
`--cursor` decoration draws an animated cursor overlay along the browser
actions; it is a visual annotation in the video, **not physical OS mouse
movement** and not evidence of hardware pointer input.

## Sensitive data boundary

Record only local/preview flows using synthetic data. Do not record user
profiles, candidate CVs, private messages, application details, payment
receipts or other personal information. Video files must remain private and
transient unless reviewed and sanitized; do not upload raw recordings to PRs
or chat.

## Basic synthetic recording

```bash
playwright-cli open http://localhost:3000
playwright-cli video-start .playwright-cli/recordings/synthetic-flow.webm --cursor
playwright-cli snapshot
# Perform a synthetic test action.
playwright-cli video-stop
playwright-cli close
```

Only use the video cursor overlay to illustrate the automation path. For
actual CSS hover/pointer hit-target tests, use Playwright's browser pointer
events and report them accurately as coordinate-based browser input, not a
physical mouse test.

## Evidence handling

- Keep filenames descriptive but free of account names, email addresses or IDs.
- Inspect recordings before sharing.
- Crop/blur/redact sensitive content and audio before producing a shareable
  artifact.
- Delete raw recordings after the finding is sufficiently documented.
