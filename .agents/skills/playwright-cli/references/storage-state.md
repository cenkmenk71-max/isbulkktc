# Browser Storage — synthetic tests only

This reference is deliberately restrictive for isbulKKTC. Browser storage can
contain Supabase sessions, refresh tokens, personal identifiers, candidate
profile data and private application state.

## Absolute boundary

- Never inspect, enumerate, print, save, restore, export, copy, or modify cookies,
  localStorage, sessionStorage, IndexedDB or authentication state in the user's
  real Chrome/Edge profile or any browser tab attached through the Playwright
  Browser Extension.
- Never run `state-save`, `state-load`, `cookie-list`, `cookie-get`,
  `localstorage-list`, `localstorage-get`, `sessionstorage-list` or similar
  read/export commands against a real-user session.
- Do not create `auth.json`, storage-state files, cookie dumps or token files
  from an actual user session. Never put auth material in shell output, logs,
  traces, chat, PRs or the repository.
- The full `storage` capability exists for controlled testing, not as permission
  to access the user's private session. Use only a newly launched isolated
  browser or a dedicated Playwright Test context with synthetic accounts/data.
- Prefer normal UI login flows and project test fixtures. Close the isolated
  test context after use. Do not preserve authentication state between tasks.

## Safe synthetic-only examples

These commands are allowed only after opening a fresh isolated local test
browser with no extension attachment and no persistent user profile:

```bash
playwright-cli open http://localhost:3000
playwright-cli localstorage-set theme dark
playwright-cli localstorage-set locale en
playwright-cli snapshot
playwright-cli close
```

The example values above are non-sensitive test preferences. Do not substitute
tokens, session identifiers, personal data or production account values.

Cookie mutation is only for a test-owned isolated context and synthetic
non-authentication test values. Avoid cookie inspection when the behavior can
be tested through the visible UI or a Playwright fixture.

## Cleanup

Close the isolated test session after the scenario. Use a named test session
and remove only its data when the task created that data and verified the exact
session name. Never use `delete-data`, `close-all` or `kill-all` against a
browser/profile that may belong to the user or another active automation.
