# Troubleshooting

- **`tsc`/`vitest` seem to be the wrong version** — your path contains a colon; move the repo.
- **Claude Code shows the server as failed** — stdout must carry only protocol; run the command by hand and check stderr. Ensure `pnpm build` ran (`servers/gateway/dist/stdio.js` exists).
- **"Not an OpenForge project"** — pass `--init` once, or create the project from the desktop Projects page.
- **`ExperimentalWarning: SQLite`** — expected on stderr; harmless.
- **ERR_PNPM_IGNORED_BUILDS** — keep `allowBuilds` in `pnpm-workspace.yaml`.
- **Writes denied** — start the gateway with `--allow read,modify`.
