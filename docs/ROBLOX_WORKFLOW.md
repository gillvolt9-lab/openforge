# Roblox workflow: UI Builder → Studio

OpenForge generates and validates; **applying to Studio is done with Roblox's official Studio MCP server** (its `execute_luau` tool), which agents typically already have. OpenForge does not yet talk to Studio itself and ships no Studio plugin (milestone M6).

## Flow
1. Author a UI spec (JSON) in the desktop **UI Builder** or let an agent call `openforge_ui_validate` / `openforge_ui_generate`.
2. The spec is validated against an allow-list of classes and typed properties (no scripts, no unknown properties, unique names, valid action targets). Design warnings (pixel-only sizes, tiny touch targets, unset text size/font) are reported separately.
3. `openforge_ui_generate` returns `buildScript` (creates the instances detached, then replaces any existing ScreenGui of that name and parents atomically) and the interaction `LocalScript` source (hover/press tweens, show/hide/toggle, and `custom` actions that fire a `UiActions` BindableEvent so your own scripts hold game logic and survive regeneration).
4. Run `buildScript` in Studio (Edit mode) via the official MCP, or save with `openforge_ui_save` to `.openforge/ui/<name>.*` for Rojo/source control.

## What was verified (2026-12-08)
- The generated build code was executed in a **real Roblox Studio runtime** (detached instances only, nothing parented into a place; the user's open place was not modified) and produced the expected tree with correct types, enums and values.
- The complete `buildScript` and runtime script (including the embedded long-string) compile under Luau (Lune's compiler) — `tests/checks.test.ts`.
- Not verified: executing the runtime LocalScript's behaviour in a running game (hover tweens, actions), appearance versus the desktop preview (the preview is an approximation), and mobile layouts on devices.

## Toolchain
Rojo, Lune and Selene are installed per-project with Rokit (`rokit.toml` in this repo: rojo 7.7.1, lune 0.11.2, selene 0.33.0). OpenForge looks for tools in `$OPENFORGE_TOOLCHAIN_DIR`, the nearest `rokit.toml` above the OpenForge install, then `$HOME` — **never in the project being checked**, because an untrusted project's `rokit.toml` could make Rokit download and run arbitrary tools. Selene uses the project's `selene.toml` when present; otherwise a fallback (`lua51` std, `undefined_variable` allowed) because Roblox globals need a generated std file that OpenForge does not download.
