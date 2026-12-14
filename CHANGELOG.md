# Changelog

## 0.5.0 (2026-12-14)
- Connect page: one click registers OpenForge (and Roblox's own Studio server) with Claude Code, Claude Desktop or Codex; three steps for the Studio plugin. The agent follows whichever project is open.
- A hand-made game look: thick outlines, hard-edged shine, ribbon titles, drawn icons in place of emoji, price buttons with coins.
- Agents steer the design: look, header, corners, grid/list/featured layout, colours, fonts, motion, their own drawn icons and per-element overrides. Unspecified choices vary with the title.
- UI animation: windows spring open, cards cascade, shine, pulse, spin, float, filling bars, counting numbers, hover growth, notifications that leave.
- New screens: battle pass, quests, level select, reward reveal, notification. Ribbon badges.
- 30 motions (was 14), upper-body layering (walk while waving) and mirroring.
- Image types: badge and game pass (512 circle), pixel item; real transparency on OpenAI; style references on OpenRouter and Gemini.

## 0.4.0 (2026-12-14)
- Designed screens: shop, inventory, daily rewards, settings, leaderboard, pop-up, main menu and HUD in six themes, built from content alone. In the UI Builder, "Describe it", and the `openforge_ui_design` MCP tool.
- Image "kind of art" presets; the built-in ComfyUI workflow now composes at the model's native size, then enlarges and re-details.
- UI preview draws gradients, strokes, layouts and size limits.
- Local image tools: transparent cut-out, sprite-sheet split, tiling colour/normal/roughness maps.
- Animation quality: smooth curves with follow-through baked to 30 fps, and 14 authored R15 motions (walk, run, jump, attacks, emotes) with anticipation and weight shifts. Generated scripts are far shorter (long ones had exceeded Studio's 200,000-character limit).
- 3D through Meshy, sound effects and music through ElevenLabs, upload to Roblox through Open Cloud, and "Enhance prompt".
- Fixed: releasing a button while hovering left it looking pressed.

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
