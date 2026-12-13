# Engineering status (2026-12-13)

Classes: **VERIFIED** (tested against the real runtime it targets) · **IMPLEMENTED** (built, not verified against its real target) · **PARTIAL** · **MOCKED** (only works against a fake) · **MISSING** · **BLOCKED** (needs something not available here).

| Feature | Status | Evidence / gap |
|---|---|---|
| macOS `OpenForge.app`, DMG, ZIP (arm64) | VERIFIED | DMG mounted, app signature checked, copy installed from it passed `scripts/packaged-smoke.mjs` 17/17; launches via `open` |
| Spotlight discovery, Dock behaviour | IMPLEMENTED | Not verified: the app was never installed in /Applications |
| Developer ID signing, notarization, stapling | BLOCKED | Only an "Apple Development" certificate exists; config is written but never exercised |
| Intel / universal build | MISSING | arm64 only, nothing else tested |
| Menus, About, ⌘, , window state, notifications, deep links, crash logs | IMPLEMENTED | State persistence is VERIFIED; menu items, notifications and `openforge://` links were not exercised by hand |
| MCP gateway (stdio, local HTTP), permissions, audit log | VERIFIED | Official SDK client against the real server; also under the app's Electron-as-Node |
| Claude Code connection | VERIFIED (handshake) | Real CLI, isolated `CLAUDE_CONFIG_DIR`: `claude mcp list` reports Connected. A model calling a tool was not tested (spends usage; the sandbox CLI was not logged in) |
| Codex connection | VERIFIED (handshake + discovery) | codex-cli 0.175.0 listed 30 tools; in one `codex exec` run the model listed the gateway resources but did not complete a tool call within the time limit |
| ChatGPT / remote MCP | MISSING | Needs public HTTPS and OAuth 2.1 |
| Tasks, ownership, file conflicts, handoffs | VERIFIED | Two SDK clients. Identity is self-reported |
| Agent registry, capability declarations, automatic assignment, retry/cancel, timelines | MISSING | |
| Studio bridge (pairing, sessions, approvals, verification) | VERIFIED | Real server; fake plugin for failure cases, real plugin code under Lune for behaviour |
| Studio session scoping | MISSING | Sessions are not tied to a project: any connected gateway can propose changes to any paired Studio (approval still required) |
| Script-change review | PARTIAL | Approval card shows the proposed source, not a diff against the current script |
| Studio plugin inside Roblox Studio | VERIFIED | `scripts/studio-live.mjs`: 18/18 operations in real Studio on a blank local place (pairing, typed properties, scripts, stale-write refusal, delete). Undo (Ctrl+Z) and the in-app approval against a live Studio were not exercised |
| Studio debugger / breakpoints / viewport capture | MISSING | |
| UI spec → Luau | VERIFIED | Build script ran in a real Studio runtime (detached); runtime interactions not exercised in a running game |
| UI Builder editing | PARTIAL | JSON editor + preview; no drag/drop hierarchy or property inspector |
| Lune / Selene / Rojo checks | VERIFIED | Real tools |
| Luau type checking | MISSING | |
| Image generation: mock | MOCKED | Synthetic gradients, labelled everywhere |
| Image generation: OpenAI, ComfyUI | MOCKED | Adapters tested against local fake servers only; no key, no ComfyUI |
| Reference-image conditioning, variations, regenerate, export button | MISSING | |
| Visual profile | VERIFIED | Local logic; providers receive it as prompt text only |
| Asset library | PARTIAL | List, search, approve, provenance, derived versions. No tags UI, import, export, dedupe or usage tracking |
| 3D generation | MOCKED | Placeholder boxes |
| GLB inspection, Blender cleanup | VERIFIED | Real Blender 5.3 |
| Blender add-on | MISSING | Headless scripts only |
| Object / Scene / Animation builders | MISSING | No nav entries, so no empty screens |
| Audio, texture/PBR, character, animation generation | MISSING | |
| API keys in macOS Keychain | IMPLEMENTED | Read path tested; write path not run (would modify your Keychain) |
| Spend limits, usage ledger | MOCKED | Against fake provider responses with user-set prices |
| Windows / Linux | PARTIAL | Libraries, gateway and bridge: tests pass on GitHub Actions Ubuntu and Windows (tool-dependent tests skip). No desktop packages, no credential store |
| Licence notices for bundled code | VERIFIED | Generated from the bundle: 21 packages, all MIT/ISC/BSD |
| Security audit, tamper-evident log, fuzzing | MISSING | |
| CI | VERIFIED | GitHub Actions: tests on Ubuntu, macOS, Windows, plus a macOS app packaging job, all passing |
