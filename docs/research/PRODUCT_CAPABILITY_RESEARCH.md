# Product capability research

_Date: 2026-12-08 · Status: M0 research. Every row states its evidence level._

**Method and limits.** ForgeGUI's capabilities below were read from the tool schemas and descriptions of the ForgeGUI MCP server that was connected in the author's session (`generation_image`, `generation_gui`, `generation_model_3d`, `generation_music`, `generation_sound_effect`, `generation_rig_3d`, `asset_prepare`, `asset_capabilities`, `style_create`, `toolbox_search`, `publication_connections_list`, `auto_separate`, plus the project/run/library tool names). No ForgeGUI generation tool was called (they spend credits). ForgeGUI's website, desktop app UI, pricing and private APIs were **not** reviewed; anything not visible in those schemas is marked *unverified*. No ForgeGUI code, assets, branding or private endpoints are used; OpenForge is an independent implementation of comparable *capabilities*.

Evidence levels: **S** = seen in a tool schema/description · **D** = vendor documentation read this session · **U** = unverified.

## Facts that shape the design

| Finding | Evidence | Consequence |
|---|---|---|
| Roblox ships an **official Studio MCP server** (tools such as `execute_luau`, `multi_edit`, `script_read`, `search_game_tree`, `inspect_instance`, `start_stop_play`, `get_console_output`, `screen_capture`, `insert_asset`) | S (visible in the tool list of the same session) | M6 must decide *wrap or coexist* before building a bespoke plugin bridge. Likely: OpenForge's Roblox layer composes with the official server rather than duplicating it. |
| Codex CLI reads stdio MCP servers from `~/.codex/config.toml` as `[mcp_servers.<id>]` with `command`, `args`, optional `env`; `codex mcp add <name> -- <cmd>` | D — [Codex MCP docs](https://developers.openai.com/codex/mcp), [config reference](https://developers.openai.com/codex/config-reference) | Snippet in the app/docs uses exactly this. Not run against a live Codex install. |
| ChatGPT custom MCP servers must be reachable over **public HTTPS**, use Streamable HTTP at a URL such as `/mcp`, and use **OAuth 2.1** + protected-resource metadata if authenticated | D — [OpenAI help: custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), [MCP tools guide](https://developers.openai.com/api/docs/guides/tools-connectors-mcp) | The local bearer-token HTTP gateway is **not** ChatGPT-compatible. ChatGPT support is deferred (M13) and needs a tunnel/proxy plus OAuth; OpenForge will not silently expose a public endpoint. |
| Claude Code supports stdio MCP via `claude mcp add <name> -- <cmd> <args>` | S/D — standard CLI behaviour; exercised in this repo only via the SDK client, not via Claude Code itself | Documented; end-to-end with the real Claude Code binary is a manual check listed in the completion report. |

## Capability comparison

| ForgeGUI capability (evidence) | OpenForge equivalent | Implementation approach | Dependencies | Limitations | Status |
|---|---|---|---|---|---|
| Image generation with typed families: thumbnail 16:9, square icon, GUI cut-out, badge, gamepass, profile icon, clothing templates (S) | AI Studio → image jobs | `ImageProvider` interface + `GenerationEngine`; request carries prompt, aspect ratio, size, count, seed, model | Per-provider API (research in M4) | Typed *families* (e.g. Roblox clothing templates) need provider-specific post-processing | **Built; OpenAI/ComfyUI adapters untested live; mock verified** |
| Reference images + style identity (immutable style revisions, up to 4 style refs, pinned on job) (S) | Project visual profile (`.openforge/visual-profile/`) | Versioned, project-isolated reference store; resolved brief attached to the job record | None | Image conditioning only works where the provider supports it | **Built** (visual profile; auto-applied to prompts; image conditioning not implemented) |
| GUI asset generation: icon/frame/panel/button, "does not insert into Studio" (S) | Visual GUI generation (separate from functional GUI) | Image provider with GUI presets; functional conversion via UI spec (M9) | Provider; Studio bridge | Image→interface is lossy; spec must be authored/approved | **Partly built**: functional GUI = UI spec → Luau (verified in real Studio); visual GUI art = image provider |
| 3D model generation, quality tiers, A/T pose, optional publish-to-Roblox delivery (S) | 3D pipeline | Provider-independent job type + GLB inspection + Blender cleanup | A 3D provider API (none verified); Blender (not installed here) | Generated meshes are not production-ready; polycount/UV/scale checks required | **Partly built**: GLB inspection, preview, Blender cleanup real; 3D provider is a mock |
| Rigging with provider rig, explicitly *not* R15 retargeting (S) | Animation workflows | Separate "reference" vs "Roblox-compatible" assets | Provider; Blender | R15 retarget is a distinct, unsolved stage | Not started (M11) |
| `asset_prepare`: GLB measure/transform, image alpha/resize, skybox from 2:1 panorama, tiled PBR set, R15 outfit (S) | Asset processing pipeline | Deterministic local processors with validation reports | sharp or pure-JS image ops; glTF tooling | Scope is large; implement per type | Partial: PNG/GLB validation, Blender cleanup |
| Tiled PBR textures with seam measurement (S) | Texture/material generation | Provider + seam check processor | Provider | — | Not started (M11) |
| Music and sound effects with duration, loop request (loop not guaranteed), per-output publication status (S) | Audio generation | Provider interface for audio; licence/provenance fields already in `AssetRecord` | Provider | Provider policies decide music licensing | Not started (M11) |
| Library search/details, personal assets, projects, runs (S) | Asset Library | Project-local `.openforge/assets` records + SQLite index | — | Search is substring-only today | **Basic built** (list, approve/reject, provenance) |
| Toolbox search of Roblox assets (S) | Integration | Roblox Open Cloud / official Studio MCP `search_asset` | Roblox API | Needs verified endpoint before implementing | Not started |
| Credit accounting / insufficient-credits handling (S) | Spend limits, usage reporting | `UsageReport` on provider results; limits enforced in engine (M4) | — | Providers differ in cost data | **Built** (daily limit + ledger; needs user-supplied prices) |
| Publish to Roblox through a user-selected creator connection (S) | Deployment tier | `deployment` permission level + per-operation approval | Roblox Open Cloud | Requires explicit user authorisation; never automatic | Permission model built; no tool yet |
| MCP access for external agents (S: the whole product is exposed as MCP tools with idempotency `request_id`s) | OpenForge MCP gateway | Official `@modelcontextprotocol/sdk`; stdio + Streamable HTTP | — | Idempotency keys not yet implemented | **Built (read tools + generate)** |
| Desktop app / visual editors (U — not reviewed) | OpenForge Desktop | Electron + React | — | Cannot compare what was not inspected | Shell built; builders are M9/M10 |

## Providers to research in M4 (not yet verified — do not rely on any of these)

Hosted image APIs (OpenAI Images and others), ComfyUI (local HTTP API), a hosted 3D generation service, Blender headless. Each needs: auth scheme, async/job model, cancellation, rate limits, pricing data, content/licence policy — read from the vendor's own docs before an adapter is written.

## ForgeGUI comparison, 2026-12-14
Sources: forgegui.com (home, docs, community assets), third-party reviews, and the tool descriptions of its MCP server. No paid generation was run.

- Strengths: hosted image models give crisp 2D icons and thumbnails on transparency; text-to-3D with textures; reference-guided style; one-click export; sound and music.
- Limits: GUI output is images that must be rebuilt as interfaces (reviewers); its rigging and animation target the provider's rig, and its tool description says Roblox R15 retargeting is not part of it.
- OpenForge's direction: working Roblox instances, real R15 KeyframeSequences, bring-your-own provider, and agent control over the design.
- Still behind: image quality without a hosted model key, AI rigging and animation generation, skyboxes, turning a picture into a UI.

## Making generated UI look less generic
Common advice: avoid default gradients, identical rounded cards and vague prompting; give every choice a reason; use real references; keep to two fonts and one accent. Applied here as dark outlines, hard two-tone shine, a title ribbon that breaks the frame, a featured item, drawn icons and per-title variation. The game-specific points are design judgment; the search found no game-UI source for them.

