# Tracing

Capture detailed execution traces for debugging and analysis. Traces can include
DOM snapshots, screenshots, network activity, request/response headers and
bodies, console messages, and cached page resources.

## Sensitive data boundary

- Record traces only for synthetic local/preview accounts and test data.
- Do not capture authentication, CV uploads, application details, payment
  evidence, private messages, or other personal data from a real-user session.
- A trace can contain cookies, authorization headers, refresh tokens or
  personal fields in request/response bodies. Do not print or upload raw traces
  to chat, GitHub issues/PRs, or public artifact storage.
- Keep traces transient and private. Before sharing a minimal diagnostic,
  inspect it for secrets/PII and redact the sensitive content. Delete the raw
  trace when it is no longer needed.
- Never attach tracing to the user's normal browser profile. Use an isolated
  synthetic context; only one automation controller may own a profile.

## Basic synthetic test usage

```bash
playwright-cli open http://localhost:3000
playwright-cli tracing-start
playwright-cli snapshot
# Perform a synthetic, non-sensitive UI action.
playwright-cli tracing-stop
playwright-cli close
```

## What traces capture

| Category | Typical contents |
|---|---|
| Actions | Clicks, fills, hovers, keyboard input, navigation |
| DOM | DOM snapshots before/after actions |
| Screenshots | Visual state at each step |
| Network | Requests, responses, headers, bodies and timing |
| Console | Console messages and runtime errors |
| Resources | Cached images, fonts, stylesheets, scripts and response bodies |

Use a trace to identify a specific failure, not as a substitute for checking
the application behavior or writing a repeatable regression test.

## Best practices

- Start tracing before the reproducible synthetic scenario.
- Stop tracing as soon as the failure or outcome has been captured.
- Preserve the exact test commit, route, locale, role and viewport with the
  finding; do not preserve raw personal data.
- Do not commit trace files or add them to PR artifacts unless the artifact has
  been reviewed and sanitized.
