# Milestones, dependencies and acceptance criteria

Ordering follows dependencies: contracts → gateway → providers → assets → Roblox bridge → QA → builders → 3D → hardening. A milestone is **done only when its acceptance tests run and pass**.

| M | Deliverable | Depends on | Acceptance criteria | Status |
|---|---|---|---|---|
| M0 | Research + architecture docs | — | Research doc with evidence levels; architecture + spec committed | **Done** |
| M1 | Monorepo, contracts, core (permissions, paths, event log, project), desktop shell | M0 | `pnpm test` green; desktop builds and launches; tests cover traversal/symlink/secret denial | **Done** (see ledger) |
| M2 | MCP gateway foundation | M1 | Real MCP client lists tools/resources, calls tools over stdio and HTTP; denied writes audited | **Done** for read tools + generate; prompts, cancellation-over-MCP, idempotency keys not done |
| M3 | Agent connections + project context | M2 | Per-client docs verified against live clients; project rules/architecture resources; session info | **Partial** — snippets documented; real Claude Code run attempted but the CLI was not authenticated in the test sandbox (unverified); Codex unverified; ChatGPT blocked on OAuth + public HTTPS |
| M4 | Provider abstraction + image gen | M2 | ≥1 *real* provider adapter verified against vendor docs with a live call; OS-keychain credentials; spend limits | **Partial** — abstraction, OpenAI + ComfyUI adapters (docs-based, tested against local fakes only), macOS Keychain, spend limits, usage ledger. **No live provider call has been made** |
| M5 | Asset library + processing | M4 | Search, tags, versioning, dedupe, usage tracking; validation per format | **Partial** — list/search box, approve/reject, provenance, derived versions, PNG/GLB validation. No tags UI, dedupe, or usage tracking |
| M6 | Roblox Studio bridge | M2 | Bridge, plugin, approvals, round-trip tests | **Partial** — bridge verified; plugin tested under Lune, never loaded in Studio |
| M7 | Luau + QA integrations | M6 | Selene/Lune/type-check run and results shown | **Done** for Lune syntax, Selene, Rojo build (real tools, in MCP and desktop). Luau type-check (luau-analyze) and Studio-side checks not done |
| M8 | Desktop app complete | M2–M7 | All sections functional | **Done for the 15 current sections**; object/scene/animation builders do not exist |
| M9 | Functional UI Builder | M6 | UI spec → real instances in Studio | **Done for generation + validation + preview**; applying to Studio is via the official MCP, not built in |
| M10 | 3D generation + Blender | M4, M5 | Provider + GLB inspection + Blender add-on | **Partial** — 3D provider interface (mock only), GLB inspection/preview, real headless Blender cleanup. No real 3D provider, no Blender add-on |
| M11 | Audio, textures, animation | M4 | Provider adapters + licence tracking | Not started |
| M12 | Handoffs, task ownership | M3 | Structured handoff record consumed by a second agent; conflict detection | **Done** (tested with two MCP clients). Agent identity is self-reported |
| M13 | Security hardening | all | Approval UI, OAuth for remote, tamper-evident log, keychain, fuzzing, dependency/licence audit | Not started |
| M14 | Public beta | M13 | Signed, notarized installers; fresh-machine install | **Partial** — arm64 app and DMG built (ad-hoc). Signing blocked: no Developer ID |
| M15 | 1.0 | M14 | — | Not started |
