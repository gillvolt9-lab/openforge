# Changelog

## 0.3.0 (2026-12-14)
- Any API provider: OpenAI, Anthropic, Gemini, OpenRouter, NVIDIA, Ollama and custom OpenAI-compatible services, several connections at once, keys in the Keychain.
- "Describe it" in the UI, scene and animation builders.
- Local ComfyUI with a built-in workflow, started on demand. First non-mock images produced.
- AI Studio provider picker; settings rebuilt.

## 0.2.0 final additions
- Scene/object builder and animation builder (desktop + `openforge_scene_generate` / `openforge_animation_generate`).
- Asset tags, import, export, duplicate detection and variations; Blender add-on.
- Script diff on approval; agent registry, task timeline and retry.
- Windows and Linux packages with a packaged-app smoke test in CI.

## 0.2.0 additions (2026-12-13)
- Packaged macOS app (arm64): icon, menus, window/settings persistence, notifications, crash logs, DMG/ZIP, licence notices.
- Roblox Studio bridge, plugin and `openforge_studio_*` tools with human approval and read-back verification.

## 0.2.0 — unreleased
- Tasks, ownership, file-claim conflicts and structured agent handoffs (MCP + desktop).
- Project visual profile with versioning, tagged references and automatic prompt augmentation.
- UI spec → validated → Luau generation (verified in a real Studio runtime), lint, desktop UI Builder with preview.
- Real Luau/Rojo checks (Lune, Selene, Rojo) in MCP and desktop; tools pinned with Rokit.
- 3D: GLB inspector/writer, mock 3D provider, wireframe preview, headless Blender cleanup into derived asset versions.
- Providers: OpenAI Images and ComfyUI adapters (untested live), macOS Keychain credentials, provider config, spend limits, usage ledger.
- Desktop: Task Manager, UI Builder, 3D Builder, provider settings, visual profile, project checks.
- Fixes found by running the desktop app: bundled `import.meta.url`, zod bundling, sandboxed preload banner, PATH for GUI launches.

## 0.1.0
- Monorepo, shared contracts, permissions, safe paths, SQLite audit log, MCP gateway (stdio + HTTP), generation engine + mock provider, desktop shell.
