# QA engineering workflows

The reusable QA guides for this repository live in `.kilo/commands/` and
`.kilo/agents/`. They complement, but do not replace, the project rules in
`AGENTS.md`, the product target in `docs/architecture-v4.md`, and implementation
status in `docs/architecture.md`.

## Verification commands

Use the scripts defined in `package.json`:

```text
bun run lint
bun run typecheck
bun run check:frontend-source
bun run test:unit
bun run test:security
bun run test:integration
bun run test:e2e
bun run test:lighthouse
bun run db:start
bun run test:db
bun run db:stop
```

Database tests require the isolated local Supabase stack. Never point them at
production. On Windows, follow the WSL2 setup in `docs/developer-tooling.md`.
Builds that could rewrite tracked Next.js config should use a throwaway
`NEXT_DIST_DIR`, as documented in `AGENTS.md`.

## Evidence and privacy

Use synthetic fixtures for tests. Treat reports, screenshots, traces, console
logs, network captures, and browser state as potentially sensitive. Redact and
review them before retention; do not commit them by default. Never include
credentials, private candidate data, payment data, cookies, or authorization
tokens in reports or Git.

Production checks are read-only unless the user explicitly authorizes a
specific production action. Do not run migrations, database tests, uploads,
deletes, payments, messages, or load tests against production.

## GitHub delivery

Do not commit, push, open a pull request, merge, or deploy unless the task
explicitly requests that action. Before a GitHub write, verify the current
repository, branch, remote, destination, protections, and CI workflow; inspect
the exact outgoing diff and scan it for secrets and private data. Never push
directly to `main` or bypass protections.

## Reporting

Report passed, failed, skipped, blocked, and not-run checks separately. Distinguish
implemented and reachable features from planned or disabled capabilities.
Automated accessibility, security, and performance checks are evidence, not
certification.
