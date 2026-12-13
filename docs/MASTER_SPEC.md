# OpenForge master specification (v0.1)

OpenForge is an open-source AI game-development environment, Roblox first. It is infrastructure and an application, **not a model**: it must work with any MCP-capable coding agent and any generation provider.

## Three systems
1. **Desktop** — Electron/React workstation: dashboard, projects, agents, studio, asset library, builders, QA, change review.
2. **MCP gateway** — the single door agents use: project tools, asset tools, generation tools; permission-checked and audited.
3. **AI Studio** — provider-independent generation engine (image now; 3D/audio/animation later) feeding a project-scoped asset library.

## Principles (acceptance criteria for every milestone)
- **Honesty:** mock output is marked `synthetic: true` everywhere; unbuilt sections say "Not implemented"; "verified" in the audit log only follows a real check.
- **Isolation:** one gateway process = one approved project. Paths are validated (no absolute, no `..`, symlink-safe, secrets denied).
- **Least privilege:** `read` by default; `modify`, `destructive`, `deployment` are separate grants; the last two also need per-operation approval. Grants are never inferred or elevated.
- **Auditability:** every tool call writes `requested → approved|denied → executed|failed → verified` rows to an append-only SQLite log kept *outside* the project. Credentials are redacted before logging.
- **No lock-in:** providers and agents are plugins behind interfaces.
- **No silent destruction / publishing / committing.**

## Scope by area (target v1.0) and current status
See [docs/MILESTONES.md](MILESTONES.md) for ordering and acceptance criteria, and the completion ledger in [docs/COMPLETION_REPORT.md](COMPLETION_REPORT.md) for what actually exists today.

## Non-goals (for now)
Other game engines; hosting a public MCP endpoint; training models; bypassing Roblox restrictions; external debugger control.
