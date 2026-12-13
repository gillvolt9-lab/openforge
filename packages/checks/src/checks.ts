import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OPENFORGE_DIR, toPosix, type Project } from "@openforge/core";
import { defaultToolchain, unpackedPath, type Toolchain } from "./toolchain.js";

export type CheckStatus = "passed" | "failed" | "skipped" | "error";
export interface Finding { file?: string; line?: number; severity: "error" | "warning"; code?: string; message: string }
export interface CheckResult { name: string; status: CheckStatus; durationMs: number; summary: string; tool?: string; findings: Finding[] }

const LUAU_EXT = /\.luau?$/;
const SKIP_DIRS = new Set(["node_modules", ".git", OPENFORGE_DIR, "Packages", "DevPackages"]);
const MAX_FILES = 2000;

/** Collect Luau files under a project-relative directory, honouring path restrictions. */
export function collectLuau(project: Project, rel = "."): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= MAX_FILES) return;
      const abs = path.join(dir, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name)) walk(abs); }
      else if (LUAU_EXT.test(d.name)) out.push(abs);
    }
  };
  const start = project.resolve(rel);
  if (fs.statSync(start).isDirectory()) walk(start); else if (LUAU_EXT.test(start)) out.push(start);
  return out.sort();
}

const timed = async (name: string, tool: string | undefined, fn: () => Promise<Omit<CheckResult, "name" | "durationMs" | "tool">>): Promise<CheckResult> => {
  const t0 = Date.now();
  try {
    const result = await fn();
    return { name, tool, durationMs: Date.now() - t0, ...result };
  } catch (e) {
    return { name, tool, durationMs: Date.now() - t0, status: "error", summary: e instanceof Error ? e.message : String(e), findings: [] };
  }
};

/** Luau syntax via Lune's compiler (compiles only; never executes project code). */
export function luauSyntax(project: Project, tc: Toolchain, rel = "."): Promise<CheckResult> {
  return timed("luau-syntax", "lune", async () => {
    const files = collectLuau(project, rel);
    if (files.length === 0) return { status: "skipped", summary: "No .lua/.luau files found.", findings: [] };
    if (!(await tc.locate("lune"))) return { status: "skipped", summary: "lune is not installed.", findings: [] };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openforge-syntax-"));
    try {
      const manifest = path.join(dir, "manifest.json");
      fs.writeFileSync(manifest, JSON.stringify({ files }));
      const script = unpackedPath(fileURLToPath(new URL("../assets/syntax-check.luau", import.meta.url)));
      const r = await tc.run("lune", ["run", script, "--", manifest]);
      if (r.code !== 0) throw new Error(`lune failed: ${r.stderr.trim().slice(0, 300)}`);
      const results = JSON.parse(r.stdout.trim().split("\n").pop()!) as { file: string; ok: boolean; error?: string }[];
      const findings: Finding[] = results.filter((x) => !x.ok).map((x) => {
        const m = /syntax error: (\d+): (.*)/.exec(x.error ?? "");
        return { file: toPosix(path.relative(project.root, x.file)), line: m ? Number(m[1]) : undefined, severity: "error" as const, message: m?.[2] ?? (x.error ?? "syntax error").split("\n")[0]! };
      });
      return { status: findings.length ? "failed" : "passed", summary: `${results.length} file(s) compiled, ${findings.length} with syntax errors.`, findings };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

/**
 * Selene lint. Uses the project's selene.toml if present; otherwise a conservative fallback
 * (`lua51`, `undefined_variable` allowed) because Roblox globals need a generated std file.
 */
export function selene(project: Project, tc: Toolchain, rel = "."): Promise<CheckResult> {
  return timed("selene", "selene", async () => {
    const files = collectLuau(project, rel);
    if (files.length === 0) return { status: "skipped", summary: "No .lua/.luau files found.", findings: [] };
    if (!(await tc.locate("selene"))) return { status: "skipped", summary: "selene is not installed.", findings: [] };
    const own = path.join(project.root, "selene.toml");
    let tmp: string | undefined;
    let config = own;
    if (!fs.existsSync(own)) {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openforge-selene-"));
      config = path.join(tmp, "selene.toml");
      fs.writeFileSync(config, 'std = "lua51"\n[rules]\nundefined_variable = "allow"\n');
    }
    try {
      const r = await tc.run("selene", ["--config", config, "--display-style", "json2", ...files], { timeoutMs: 120_000 });
      const findings: Finding[] = [];
      let parseErrors = 0;
      for (const line of r.stdout.split("\n")) {
        if (!line.startsWith("{")) continue;
        const j = JSON.parse(line);
        if (j.type === "Diagnostic") {
          findings.push({ file: toPosix(path.relative(project.root, j.primary_label.filename)), line: j.primary_label.span.start_line + 1, severity: j.severity === "Error" ? "error" : "warning", code: j.code, message: j.message });
        } else if (j.type === "Summary") parseErrors = j.parse_errors;
      }
      if (r.code !== 0 && findings.length === 0 && !r.stdout.includes('"Summary"')) throw new Error(`selene failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
      const errors = findings.filter((f) => f.severity === "error").length + parseErrors;
      return { status: errors ? "failed" : "passed", summary: `${files.length} file(s) linted: ${errors} error(s), ${findings.length - findings.filter((f) => f.severity === "error").length} warning(s)${own === config ? "" : " (fallback config: undefined_variable allowed)"}.`, findings };
    } finally {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}

/** `rojo build` into a temp file: validates the project file and the sources it maps. */
export function rojoBuild(project: Project, tc: Toolchain, projectFile = "default.project.json"): Promise<CheckResult> {
  return timed("rojo-build", "rojo", async () => {
    const pf = project.resolve(projectFile);
    if (!fs.existsSync(pf)) return { status: "skipped", summary: `No ${projectFile} in the project.`, findings: [] };
    if (!(await tc.locate("rojo"))) return { status: "skipped", summary: "rojo is not installed.", findings: [] };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openforge-rojo-"));
    try {
      const out = path.join(dir, "out.rbxm");
      const r = await tc.run("rojo", ["build", pf, "-o", out]);
      if (r.code === 0 && fs.existsSync(out)) return { status: "passed", summary: `Built ${projectFile} (${fs.statSync(out).size} bytes).`, findings: [] };
      const msg = (r.stderr || r.stdout).replace(/\x1b\[[0-9;]*m/g, "").trim();
      return { status: "failed", summary: `rojo build failed.`, findings: [{ file: projectFile, severity: "error", message: msg.split("\n").filter(Boolean).slice(0, 4).join(" ") }] };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

export type CheckName = "luau-syntax" | "selene" | "rojo-build";

/** Run the requested checks. Nothing is "passed" unless the tool actually ran and succeeded. */
export async function runChecks(project: Project, opts: { checks?: CheckName[]; path?: string; toolchain?: Toolchain } = {}): Promise<CheckResult[]> {
  const tc = opts.toolchain ?? defaultToolchain(project.root);
  const want = opts.checks ?? ["luau-syntax", "selene", "rojo-build"];
  const out: CheckResult[] = [];
  if (want.includes("luau-syntax")) out.push(await luauSyntax(project, tc, opts.path));
  if (want.includes("selene")) out.push(await selene(project, tc, opts.path));
  if (want.includes("rojo-build")) out.push(await rojoBuild(project, tc));
  return out;
}
