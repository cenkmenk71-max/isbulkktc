# Browser Session Management

**Security first:** this reference applies to CLI-created isolated test
sessions. Do not inspect or manipulate the user's regular Chrome/Edge profile.
Do not start a second controller for a browser profile already owned by Kilo's
Playwright MCP extension. Never use CLI attach and MCP extension control at the
same time on the same profile or tab.

## Named isolated browser sessions

Use named sessions to keep synthetic test contexts separate:

```bash
playwright-cli -s=public-smoke open http://localhost:3000
playwright-cli -s=public-smoke snapshot
playwright-cli -s=public-smoke close
```

Each isolated test session has independent cookies, local/session storage,
IndexedDB, cache, history and tabs. Treat all of these as synthetic test data
only. Never migrate state from a real user profile into a test session.

## Session commands

```bash
playwright-cli list
playwright-cli -s=public-smoke close
```

Avoid broad cleanup commands (`close-all`, `kill-all`, `delete-data`) unless
you have enumerated the active CLI sessions and confirmed they were created by
this task. Never run them against a user's normal browser profile or an
extension-attached session.

## Persistent profiles

Do not use `--persistent` or a custom profile directory for the user's normal
browser or an authenticated extension-attached session. Persistent profiles
are permitted only when a task explicitly requires a disposable synthetic
test profile, the directory is dedicated to that test, and it is not shared
with the user's browser.

Prefer in-memory sessions for test runs.

## Attaching to a paused test browser

The CLI can attach to a Playwright Test debug browser only when that test
process intentionally exposes an attachable session. Use this only for an
isolated synthetic test run, not to take control of the Chrome/Edge profile
already controlled by Kilo MCP.

```bash
playwright-cli attach tw-XXXX
playwright-cli snapshot
playwright-cli detach
```

For the user's approved real browser tab, use the official Kilo Playwright MCP
Browser Extension as the single controller. Do not launch `playwright-cli
attach --extension` concurrently with it.

## Best practices

- Name isolated sessions by purpose, e.g. `public-smoke` or `candidate-e2e`.
- Use local/preview and synthetic accounts for any write action.
- Do not put credentials or browser state in command arguments, output or files.
- Close only the test session created for the current task.
