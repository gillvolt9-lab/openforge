# Contributing

1. Use a colon-free checkout path, Node ≥ 24, pnpm.
2. `pnpm install && pnpm test` must pass before a PR.
3. Tests first for new behaviour (unit + an integration test when it crosses the MCP boundary).
4. Contracts live in `packages/shared-types` (zod); don't duplicate types.
5. Honesty rule: never present mock output, unverified integrations or unbuilt features as working. Mark synthetic data `synthetic: true`; cite vendor docs in provider adapters; don't invent API endpoints.
6. Security-sensitive changes (paths, permissions, gateway auth, credentials) need a second reviewer. Report vulnerabilities per [SECURITY.md](SECURITY.md), not in public issues.
7. Commit messages: `type: description` (feat, fix, refactor, docs, test, chore, perf, ci).
