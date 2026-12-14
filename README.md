# OpenForge

[![CI](https://github.com/gillvolt9-lab/openforge/actions/workflows/ci.yml/badge.svg)](https://github.com/gillvolt9-lab/openforge/actions/workflows/ci.yml)

Open-source AI game-development environment, **Roblox first**: a desktop app, an MCP gateway any coding agent can connect to, and a provider-independent asset-generation engine. OpenForge is not a model and does not depend on one vendor.

> **Status: v0.2 pre-release.** Useful today for: giving coding agents safe, audited access to a Roblox project; validating and generating Roblox UI (verified in a real Studio runtime); running real Luau/Rojo checks; inspecting and cleaning 3D models with Blender; coordinating several agents on tasks with structured handoffs; and project-scoped visual profiles. **The generation providers are not battle-tested: the only provider that has run against anything real is the mock (synthetic placeholders, not AI). The OpenAI and ComfyUI adapters are implemented to vendor docs and tested against local fakes only.** Full ledger: [docs/COMPLETION_REPORT.md](docs/COMPLETION_REPORT.md).

## What works
- **Desktop app**: macOS `.app`/DMG (tested as a packaged app, see [macOS release](docs/MACOS_RELEASE.md)); Windows and Linux builds (`package:win`, `package:linux`) are launched and tested in CI; they are unsigned and store API keys only from environment variables.
- **MCP gateway** for any agent: project tools, permissions, audit log, tasks, handoffs, agent registry, visual profile, UI/scene/animation generation, Luau/Rojo checks, 3D inspection and Roblox Studio tools.
- **Roblox Studio bridge + plugin**: agents propose changes, you approve them (with a script diff), results are read back. See [plugin guide](docs/ROBLOX_PLUGIN.md).
- **Builders**: UI, scene/object and animation builders that generate Luau.
- **Asset library**: generate, import, tag, approve, vary and export; Blender add-on and headless cleanup.
- **AI Studio** behind a provider abstraction. **Only the mock provider has produced output**; the OpenAI and ComfyUI adapters are untested against the real services.

The exact state of every feature (verified, mocked, missing, blocked) is in [docs/STATUS.md](docs/STATUS.md).

## Install from source
There are no prebuilt downloads: clone and build. Do not clone into a path containing `:`.

## Quick start
```bash
git clone https://github.com/gillvolt9-lab/openforge.git && cd openforge
pnpm install && pnpm test
node servers/gateway/dist/stdio.js --project /path/to/project --init --allow read,modify
pnpm --filter @openforge/desktop package    # apps/desktop/release/mac-arm64/OpenForge.app
```
Docs: [INSTALL](docs/INSTALL.md) · [agent connections](docs/AGENT_CONNECTIONS.md) · [Roblox workflow](docs/ROBLOX_WORKFLOW.md) · [architecture](docs/architecture/ARCHITECTURE.md) · [providers](docs/PROVIDER_GUIDE.md) · [milestones](docs/MILESTONES.md) · [troubleshooting](docs/TROUBLESHOOTING.md) · [research](docs/research/PRODUCT_CAPABILITY_RESEARCH.md)

## Licence
MIT (chosen over Apache-2.0 for simplicity; Apache-2.0's patent grant is worth revisiting before 1.0). Dependency licences have **not** been audited. OpenForge is inspired by publicly observable capabilities of similar products and contains none of their code, assets or branding.
