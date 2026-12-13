#!/usr/bin/env bash
# Registers the OpenForge gateway with Claude Code for one project (read-only).
# Review before running: it changes your Claude Code MCP configuration.
set -euo pipefail
PROJECT="${1:?usage: claude-code.sh /absolute/path/to/project}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
claude mcp add openforge -- node "$REPO/servers/gateway/dist/stdio.js" --project "$PROJECT" --allow read
