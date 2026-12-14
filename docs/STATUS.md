# Engineering status (2026-12-13)

Classes: **VERIFIED** (tested against the real runtime it targets) · **IMPLEMENTED** (built, not verified against its real target) · **PARTIAL** · **MOCKED** (only works against a fake) · **MISSING** · **BLOCKED** (needs something not available here).

| Feature | Status | Evidence / gap |
|---|---|---|
| macOS `OpenForge.app`, DMG, ZIP (arm64) | VERIFIED | DMG mounted, app signature checked, copy installed from it passed `scripts/packaged-smoke.mjs` 17/17; launches via `open` |
| Spotlight discovery, Dock behaviour | IMPLEMENTED | Installed in /Applications and opened; Spotlight and Dock not checked by hand |
| Developer ID signing, notarization, stapling | BLOCKED | Only an "Apple Development" certificate exists; config is written but never exercised |
| Intel / universal build | MISSING | arm64 only, nothing else tested |
| Menus, About, ⌘, , window state, notifications, deep links, crash logs | IMPLEMENTED | State persistence is VERIFIED; menu items, notifications and `openforge://` links were not exercised by hand |
| MCP gateway (stdio, local HTTP), permissions, audit log | VERIFIED | Official SDK client against the real server; also under the app's Electron-as-Node |
| Claude Code connection | VERIFIED (handshake) | Real CLI, isolated `CLAUDE_CONFIG_DIR`: `claude mcp list` reports Connected. A model calling a tool was not tested (spends usage; the sandbox CLI was not logged in) |
| Codex connection | VERIFIED (handshake + discovery) | codex-cli 0.175.0 listed 30 tools; in one `codex exec` run the model listed the gateway resources but did not complete a tool call within the time limit |
| ChatGPT / remote MCP | MISSING | Needs public HTTPS and OAuth 2.1 |
| Tasks, ownership, file conflicts, handoffs | VERIFIED | Two SDK clients. Identity is self-reported |
| Agent registry, capability matching, task timeline, retry | VERIFIED | Unit tests; identity and capabilities are self-declared. Matching suggests agents; nothing dispatches work automatically |
| Studio bridge (pairing, sessions, approvals, verification) | VERIFIED | Real server; fake plugin for failure cases, real plugin code under Lune for behaviour |
| Studio session scoping | MISSING | Sessions are not tied to a project: any connected gateway can propose changes to any paired Studio (approval still required) |
| Script-change review | VERIFIED | Approval card shows a line diff against the script as it is in Studio (diff unit-tested; not exercised against a live Studio) |
| Studio plugin inside Roblox Studio | VERIFIED | `scripts/studio-live.mjs`: 18/18 operations in real Studio on a blank local place (pairing, typed properties, scripts, stale-write refusal, delete). Undo (Ctrl+Z) and the in-app approval against a live Studio were not exercised |
| Studio debugger / breakpoints / viewport capture | MISSING | |
| UI spec → Luau | VERIFIED | Build scripts ran in real Studio |
| Designed screens (13 screens, 6 themes, style controls) | VERIFIED (samples) | Sample screens and three steered variants looked at in real Studio on a desktop viewport; shop shown at phone-landscape size before the restyle only. Buy, close, collect and the entrance animations exercised in a play test. Not every theme or style combination looked at |
| UI Builder editing | PARTIAL | JSON editor + preview; no drag/drop hierarchy or property inspector |
| Lune / Selene / Rojo checks | VERIFIED | Real tools |
| Luau type checking | MISSING | |
| Image generation: mock | MOCKED | Synthetic gradients, labelled everywhere |
| Cut-out, sheet split, texture maps | VERIFIED (cut-out), IMPLEMENTED (others) | Cut-out looked at on a real render: clean, but holes enclosed by the object stay. Split and texture maps tested on synthetic images only. Normal and roughness are estimates from brightness |
| 3D: Meshy | IMPLEMENTED | Built to Meshy's published API, tested against a local fake. Never called with a real key |
| Sound and music: ElevenLabs | IMPLEMENTED | Same: never called with a real key |
| Upload to Roblox (Open Cloud) | IMPLEMENTED | Same: nothing has been uploaded |
| Rigging, animation generation, skyboxes, GUI from a picture | MISSING | ForgeGUI offers these; OpenForge does not |
| One-click Claude Code and Codex connection | VERIFIED | Real CLIs against throwaway config folders; `claude mcp list` connected. Claude Desktop config merging tested on temporary files only |
| Image generation: local ComfyUI | VERIFIED | Real ComfyUI with Stable Diffusion 1.5 on Apple Silicon, from the packaged app, which starts the server itself. On a 16 GB Mac a 768px two-pass render took about 3.5 minutes; 1024px did not finish in 8 minutes. Custom workflow files: tested against a fake only |
| Image generation: OpenAI, OpenRouter, Gemini | IMPLEMENTED | Built to the vendors' published request shapes, tested against local fakes. Never called with a real key |
| Image generation: NVIDIA | IMPLEMENTED (least certain) | NVIDIA's reference page refused automated access; the request follows independent working clients. Never called with a real key |
| Text models: Ollama | VERIFIED (small model is unreliable) | `qwen2.5:3b` ran for real; see the drafting row |
| "Describe it" drafting | PARTIAL | With `qwen2.5:3b` locally: designed screens passed 3 of 3 on the first try; animation passes; scene is hit and miss; the "free layout" UI option failed every run. Not yet run with any hosted model |
| Text models: OpenAI, Anthropic, Gemini, OpenRouter, NVIDIA, custom | IMPLEMENTED | Anthropic through the official SDK. Never called with a real key |
| Variations, export | IMPLEMENTED | New-seed variation and export from the library. Reference-image conditioning: MISSING |
| Visual profile | VERIFIED | Local logic; providers receive it as prompt text only |
| Asset library | VERIFIED | Search, category/approval filters, tags, import, export without overwrite, duplicate detection, provenance, versions. Usage tracking MISSING |
| 3D generation | MOCKED | Placeholder boxes |
| GLB inspection, Blender cleanup | VERIFIED | Real Blender 5.3 |
| Blender add-on | VERIFIED | Real Blender 5.3 headless: inspect, cleanup/decimate, send to project inbox; app imports it. The sidebar panel was not clicked by hand |
| Scene/Object builder | VERIFIED (Lune) | Generated code builds the right instances under `@lune/roblox`; not run in real Studio. No drag gizmos, meshes or terrain |
| Animation builder | VERIFIED | Creates a real KeyframeSequence; in Studio, Roblox's animator loaded and played one. R6 output not looked at; not published as an asset |
| Motion library and smoothing (30 R15 motions) | VERIFIED (poses) | Every motion posed on a real R15 rig at seven moments and looked at; not judged by an animator. Layering and mirroring tested in code, not looked at |
| AI character and animation generation | MISSING | |
| API keys in macOS Keychain | VERIFIED | Store, replace and delete run with a dummy value, then removed |
| Spend limits, usage ledger | MOCKED | Against fake provider responses with user-set prices |
| Windows / Linux desktop | VERIFIED (launch and core flows) | CI builds both and drives the packaged app: project, gateway, builders, mock generation, restart persistence. Luau checks and the Studio flow are skipped there (no tools). Unsigned; no OS credential store (env vars only); never used by a person |
| Licence notices for bundled code | VERIFIED | Generated from the bundle: 21 packages, all MIT/ISC/BSD |
| Security audit, tamper-evident log, fuzzing | MISSING | |
| CI | VERIFIED | GitHub Actions: tests on Ubuntu, macOS, Windows, plus a macOS app packaging job, all passing |
