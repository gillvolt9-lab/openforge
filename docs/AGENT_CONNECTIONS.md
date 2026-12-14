# Connecting agents

Each gateway process serves **one project** with an explicit permission grant. Build first: `pnpm install && pnpm build`.

Common arguments: `--project <dir>` (must contain `.openforge/project.json`, or pass `--init` to create it), `--allow read[,modify]` (default `read`).

| Client | Transport | Status | How |
|---|---|---|---|
| Any MCP SDK client | stdio | **Tested** (`tests/gateway.test.ts` spawns the server and uses the official `Client`) | `node servers/gateway/dist/stdio.js --project <dir>` |
| Claude Code | stdio | **Handshake verified** with the real CLI (`claude mcp list` → Connected, isolated config). Tool use by a model not tested | `claude mcp add openforge -- node /abs/path/servers/gateway/dist/stdio.js --project /abs/project --allow read` |
| OpenAI Codex CLI | stdio | **Handshake and tool discovery verified** with codex-cli 0.175.0 (30 tools listed). Tool use by a model not tested | `codex mcp add openforge -- node …/stdio.js --project …` or `[mcp_servers.openforge]` in `~/.codex/config.toml` |
| Local HTTP clients | Streamable HTTP | **Tested** | `OPENFORGE_HTTP_TOKEN=<16+ chars> node servers/gateway/dist/http.js --project <dir> --port 8787` → `http://127.0.0.1:8787/mcp`, header `Authorization: Bearer <token>` |
| ChatGPT custom MCP | remote HTTPS + OAuth 2.1 | **Not supported** | OpenAI requires a public HTTPS endpoint and OAuth for authenticated servers ([source](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)). Planned M13; will require an explicit user-run tunnel. |

## One click
Open a project, then **Connect**. Press **Connect** beside Claude Code, Claude Desktop or Codex and confirm. It registers an `openforge` server that follows whichever project is open in the app, and adds Roblox's own `Roblox_Studio` server if that name is free. Claude Desktop's config is backed up first. No separate Node install is needed. The manual commands below still work.

## Tools
**read:** `openforge_project_info`, `openforge_list_files`, `openforge_read_file`, `openforge_list_assets`, `openforge_list_providers`, `openforge_job_status`, `openforge_usage`, `openforge_visual_context`, `openforge_task_list`, `openforge_task_context`, `openforge_run_checks` (Lune/Selene/Rojo), `openforge_ui_validate`, `openforge_ui_generate`, `openforge_inspect_model`.
**modify** (needs `--allow modify`): `openforge_generate_image`, `openforge_generate_model`, `openforge_cleanup_model` (Blender), `openforge_cancel_generation`, `openforge_visual_profile_update`, `openforge_ui_save`, `openforge_task_create`, `openforge_task_claim`, `openforge_task_update`, `openforge_task_release`, `openforge_task_handoff`.
**Resources:** `openforge://project/manifest`, `openforge://project/rules`, `openforge://project/visual-profile`, `openforge://assets/{id}`.

## Roblox Studio tools
Need OpenForge Desktop running and the [plugin](ROBLOX_PLUGIN.md) paired. **read:** `openforge_studio_sessions`, `openforge_studio_read`, `openforge_studio_status`. **modify** (grant + your approval): `openforge_studio_change`. **destructive** (grant + your approval): `openforge_studio_delete`.

## Packaged app
Agents can run the gateway with the app's own runtime; the AI Agents page prints the exact command (`ELECTRON_RUN_AS_NODE=1`).

## Multi-agent handoffs
Agents are identified by the client name they send at MCP initialisation (e.g. `claude-code`, `codex`) — self-reported, not authenticated, and two sessions of the same client share an identity. Ownership, file claims and handoffs are enforced per that name. Flow: `task_create` → `task_claim` (with files) → work → `task_handoff` (summary, decisions, files, validation actually run, outstanding) → the next agent calls `task_context` and `task_claim`. Verified with two real MCP clients in `tests/tasks.test.ts`. Only shared project state is transferred, never a model's private context.

## Errors
Tool failures return `isError: true` with JSON `{ "error": { "code", "message" } }`; codes: `permission_denied`, `approval_required`, `path_denied`, `verification_failed`, `tool_error`. Invalid arguments are rejected by schema validation.

## Caveats
Client name in the audit log is self-reported by the client. The HTTP gateway is stateless and single-token.
