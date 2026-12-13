# Install (from source)

Requirements: Node ≥ 24, pnpm ≥ 10 (developed on 12.3), macOS/Linux/Windows. **Do not clone into a path containing `:`** — npm/pnpm put `node_modules/.bin` on `PATH`, which is colon-separated, and tools silently resolve to the wrong binary.

```bash
pnpm install
pnpm test          # typechecks everything, runs 28+ tests
pnpm --filter @openforge/desktop build
pnpm --filter @openforge/desktop start
```

No API keys are needed: the mock provider is built in. `onlyBuiltDependencies`/`allowBuilds` in `pnpm-workspace.yaml` permit the Electron and esbuild install scripts.

Optional tools (used when present; absent tools make checks `skipped`, never `passed`):
- Rojo, Lune, Selene via [Rokit](https://github.com/rojo-rbx/rokit): this repo's `rokit.toml` pins them; run `rokit install` in the repo root (downloads binaries).
- Blender (headless cleanup): found at `/Applications/Blender.app`, common Linux/Windows paths, or `$OPENFORGE_BLENDER`.

Environment: `OPENFORGE_HOME` (data dir, default `~/.openforge`), `OPENFORGE_PROVIDERS` (providers.json path), `OPENFORGE_KEY_<PROVIDER>` (API keys), `OPENFORGE_TOOLCHAIN_DIR`, `OPENFORGE_TOOL_PATH`, `OPENFORGE_STATE_DIR`.
