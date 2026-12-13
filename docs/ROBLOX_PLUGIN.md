# OpenForge Studio plugin

Source: `integrations/roblox-plugin/` (`Core.luau` operations, `Transport.luau` protocol, `init.server.luau` UI).

**Status:** verified in real Roblox Studio (18/18 operations on a blank place, `scripts/studio-live.mjs`) and under Lune in the test suite.

## Set up
1. Open OpenForge Desktop → Roblox Studio → **Install plugin** (copies `OpenForge.rbxm` to `~/Documents/Roblox/Plugins`), then restart Studio.
2. In Studio: Plugins → OpenForge. Enter the port and pairing code shown in the desktop app. Allow HTTP to localhost when Studio asks.
3. Start the agent's gateway with `--allow read,modify` (add `destructive` to permit delete proposals).

Manual build: `rojo build integrations/roblox-plugin/default.project.json -o OpenForge.rbxm`.

## First run check (do this on an empty test place, not a real project)
Pair; ask your agent for `openforge_studio_read` `explorer.list`; then `openforge_studio_change` `instance.create` a Part, approve it in the app, confirm it appears, and press Ctrl+Z in Studio.

## What it can do
Read hierarchy, properties, selection, scripts and output. Create (allow-listed classes), set properties, rename, move, write scripts (refused if the script changed since it was read) and delete. Every change needs your approval in the desktop app, is one undo step, and is read back before it is called "verified". It cannot run arbitrary Luau, publish, or debug.

## Security
Loopback only. Pairing code (8 characters, 10 minutes, five wrong tries locks for a minute) → per-session token held in memory. Agents use a different token and cannot approve: approval exists only in the desktop UI. A program running as your own user could read `~/.openforge/bridge.json` and *propose* changes; they still wait for your approval.

Studio sessions are **not scoped to a project**: an agent connected to any project can propose changes to any paired Studio. Read the requester and place before approving. The approval card shows proposed script source, not a diff.

## Troubleshooting
"Cannot reach OpenForge": the desktop app must be running; check the port; allow the plugin's HTTP permission (Plugins → Manage Plugins). "Session ended": pair again with a new code. "matches N siblings": rename duplicates so the path is unique.
