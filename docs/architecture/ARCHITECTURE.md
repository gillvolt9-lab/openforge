# Architecture

```
 MCP agents (Claude Code, Codex, …)            Desktop (Electron main + React renderer)
        │ stdio / Streamable HTTP (127.0.0.1)            │ typed IPC (preload, contextIsolation)
        ▼                                                ▼
   servers/gateway  ───────────────►  packages/core  ◄──── apps/desktop/src/main/service.ts
        │   guarded() wrapper            permissions · paths · project · event-log (SQLite)
        ▼
   packages/generation-engine   providers (mock today) → jobs → AssetStore (.openforge/assets)
        ▲
   packages/shared-types  (zod schemas: the only place contracts are defined)
```

## Deviations from the directive's package tree (decision record)
The directive suggested ~30 packages. They are **collapsed** into the packages below and new ones are added only when a feature needs them:

| Directive packages | Now lives in |
|---|---|
| shared-types, protocol | `packages/shared-types` |
| permissions, project-context, event-log, config | `packages/core` (separate files; split when a second consumer needs one) |
| generation-engine, asset-library, asset-processing | `packages/generation-engine` (`engine.ts`, `asset-store.ts`, `png.ts`) |
| servers/gateway | `servers/gateway` |
| apps/desktop | `apps/desktop` |
| providers/* (images, local), integrations | `packages/providers` (OpenAI, ComfyUI adapters, credentials, config) |
| builders/ui-builder | `packages/ui-builder` (spec, validation, Luau codegen, lint) |
| qa, luau | `packages/checks` (Lune syntax, Selene, Rojo build, toolchain lookup) |
| models-3d, blender | `packages/model-tools` (GLB inspect/write/mesh, headless Blender cleanup) |
| task-engine | `TaskStore` in `packages/core` |
| roblox/studio bridge, object/scene/animation builders, audio, git | **not created** |

Dependency direction: `shared-types ← core ← generation-engine ← providers/checks ← gateway`; `ui-builder` and `model-tools` are leaf libraries; the desktop consumes all of them (and the gateway's `buildWorkspace`). No cycles (enforced by TypeScript project references).

## Key decisions
| Decision | Why | Trade-off |
|---|---|---|
| Electron + React + Tailwind v4 (as preferred) | Matches directive; shares TS packages with the gateway | Larger runtime than Tauri; revisit only if install size matters |
| `node:sqlite` (built-in) instead of `better-sqlite3` | No native rebuild against Electron's ABI; verified present in Node 24 and Electron 38 (Node 22.22) | Experimental in Node (emits a warning to stderr); schema kept trivial so swapping is cheap |
| Audit log outside the project (`~/.openforge/state/<projectId>.sqlite`) | An agent with file tools cannot read or tamper with it | Not portable with the repo; the portable data is `.openforge/` |
| Gateway = one project per process | Hard isolation without per-call project routing | Multiple projects need multiple server entries |
| Stateless Streamable HTTP | Simple, no session store | No server→client notifications over HTTP yet |
| Provider contract: `generateImage(req, {signal, onProgress})` returning files + usage | Cancellation via `AbortSignal`, retries/limits in the engine so providers stay thin | Providers with webhook-style jobs will need a polling adapter |
| Esbuild bundles main/preload to CJS; Vite builds renderer | Fewer moving parts than electron-vite; sandboxed preload must be CJS | Hand-rolled `build.mjs` |
| zod is **external** in the Electron bundle; `import.meta.url` is shimmed | Bundling zod 4 into CJS broke class initialisation; asset files are located via `import.meta.url`, which esbuild's CJS output lacks (found by the desktop smoke test) | Desktop needs `node_modules` at runtime; packaging must include them |
| Tool lookup never searches the project directory | A project `rokit.toml` is untrusted input and could make Rokit fetch/run arbitrary tools | Users keep tools in OpenForge's toolchain |
| Repo must live in a **colon-free path** | pnpm/npm prepend `<cwd>/node_modules/.bin` to `PATH` (colon-separated); a colon in the path silently ran a global `tsc` instead of the pinned one (observed) | Documented in INSTALL |

## Security model
- Desktop renderer: `contextIsolation`, `sandbox`, no `nodeIntegration`, CSP `default-src 'self'`, navigation and window-open locked, permission requests denied. The renderer only has the typed `OpenForgeApi`.
- Gateway HTTP: binds `127.0.0.1`, constant-time bearer check, Origin allow-list (localhost only), 1 MB body cap, token ≥16 chars.
- stdio gateway: stdout is protocol-only; logs go to stderr.
- Project reads: size-capped, UTF-8 only (binary refused), `.env*`, keys, `.git`, `.ssh`, `.openforge/secrets` denied.
- Known gaps (tracked for M13): no per-operation approval UI yet (no destructive tool exists), HTTP token is single static secret, agent identity is self-reported, audit log is not tamper-evident (no hash chain), no OS-keychain credential store yet.
