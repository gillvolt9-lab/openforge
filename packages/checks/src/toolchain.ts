import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** GUI-launched apps often inherit a minimal PATH; add the places Roblox toolchains are normally installed. */
export function toolEnv(): NodeJS.ProcessEnv {
  const extra = [
    ...(process.env.OPENFORGE_TOOL_PATH?.split(path.delimiter) ?? []),
    path.join(process.env.ROKIT_HOME ?? path.join(os.homedir(), ".rokit"), "bin"),
    path.join(os.homedir(), ".aftman", "bin"), path.join(os.homedir(), ".cargo", "bin"), "/opt/homebrew/bin", "/usr/local/bin",
  ].filter(Boolean);
  return { ...process.env, PATH: [...extra, process.env.PATH].filter(Boolean).join(path.delimiter) };
}

export interface RunResult { code: number; stdout: string; stderr: string }

/**
 * Rokit installs tools as shims that only work when a rokit.toml is found from the working
 * directory upwards. We try the project first, then the OpenForge toolchain directory.
 */
export class Toolchain {
  private readonly cache = new Map<string, { cwd: string; version: string } | null>();

  constructor(private readonly dirs: string[]) {}

  async locate(tool: string): Promise<{ cwd: string; version: string } | null> {
    if (this.cache.has(tool)) return this.cache.get(tool)!;
    for (const cwd of this.dirs) {
      if (!fs.existsSync(cwd)) continue;
      try {
        const r = await exec(tool, ["--version"], { cwd, timeout: 5000, env: toolEnv() });
        const hit = { cwd, version: r.stdout.trim().split("\n")[0] ?? "" };
        this.cache.set(tool, hit);
        return hit;
      } catch { /* try the next directory */ }
    }
    this.cache.set(tool, null);
    return null;
  }

  async run(tool: string, args: string[], opts: { timeoutMs?: number } = {}): Promise<RunResult> {
    const loc = await this.locate(tool);
    if (!loc) throw new Error(`${tool} is not installed (no rokit.toml entry found).`);
    try {
      const r = await exec(tool, args, { cwd: loc.cwd, timeout: opts.timeoutMs ?? 60_000, maxBuffer: 16e6, env: toolEnv() });
      return { code: 0, stdout: r.stdout, stderr: r.stderr };
    } catch (e) {
      const err = e as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean; message: string };
      if (err.killed) throw new Error(`${tool} timed out`);
      return { code: typeof err.code === "number" ? err.code : 1, stdout: err.stdout ?? "", stderr: err.stderr ?? err.message };
    }
  }
}

/**
 * Tool lookup directories. The *project* directory is deliberately not searched: a project's
 * rokit.toml is untrusted input and could make Rokit fetch and run arbitrary tools.
 */
export function defaultToolchain(_projectRoot?: string): Toolchain {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dirs = [process.env.OPENFORGE_TOOLCHAIN_DIR, findUp(here, "rokit.toml"), toolchainDir(), os.homedir()].filter((d): d is string => !!d);
  return new Toolchain(dirs);
}

/** Per-user toolchain directory holding a rokit.toml (seeded by the desktop app). */
export function toolchainDir(): string {
  return path.join(process.env.OPENFORGE_HOME ?? path.join(os.homedir(), ".openforge"), "toolchain");
}

/** Nearest ancestor of `from` (within 8 levels) that contains `file`; works from src, dist and bundles. */
function findUp(from: string, file: string): string | undefined {
  let dir = from;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, file))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Files inside app.asar cannot be read by external tools; use the unpacked copy when packaged. */
export function unpackedPath(p: string): string {
  const alt = p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  return alt !== p && fs.existsSync(alt) ? alt : p;
}
