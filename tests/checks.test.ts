import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { Toolchain, defaultToolchain, runChecks } from "@openforge/checks";
import { generateLuau } from "@openforge/ui-builder";
import { tmpDir } from "./helpers.js";

const tc = defaultToolchain();
const hasLune = !!(await tc.locate("lune"));
const hasSelene = !!(await tc.locate("selene"));
const hasRojo = !!(await tc.locate("rojo"));
const mk = (files: Record<string, string>) => {
  const root = tmpDir();
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); }
  return Project.open(root, { init: true });
};
const by = (rs: Awaited<ReturnType<typeof runChecks>>, n: string) => rs.find((r) => r.name === n)!;

describe("real Luau checks (skipped, not faked, when a tool is missing)", () => {
  it.skipIf(!hasLune)("passes clean code and reports real syntax errors with line numbers", async () => {
    const ok = await runChecks(mk({ "src/a.luau": "local x: number = 1\nprint(x)\n" }), { checks: ["luau-syntax"] });
    expect(by(ok, "luau-syntax").status).toBe("passed");
    const bad = await runChecks(mk({ "src/a.luau": "local x = 1\nprint(x\n", "src/b.luau": "return 1\n" }), { checks: ["luau-syntax"] });
    const r = by(bad, "luau-syntax");
    expect(r.status).toBe("failed");
    expect(r.findings[0]).toMatchObject({ file: "src/a.luau", severity: "error" });
    expect(r.findings[0]!.line).toBeGreaterThan(0);
    expect(r.findings).toHaveLength(1);
  });
  it.skipIf(!hasSelene)("lints with selene and reports warnings by file and line", async () => {
    const r = by(await runChecks(mk({ "src/a.luau": "local unused = 1\nprint('x')\n" }), { checks: ["selene"] }), "selene");
    expect(r.status).toBe("passed");
    expect(r.findings[0]).toMatchObject({ file: "src/a.luau", line: 1, code: "unused_variable", severity: "warning" });
  });
  it.skipIf(!hasRojo)("builds a valid Rojo project and fails an invalid one", async () => {
    const good = mk({ "default.project.json": JSON.stringify({ name: "T", tree: { $className: "DataModel", ServerScriptService: { $className: "ServerScriptService", $path: "src" } } }), "src/a.server.luau": "print(1)" });
    expect(by(await runChecks(good, { checks: ["rojo-build"] }), "rojo-build").status).toBe("passed");
    const bad = mk({ "default.project.json": "{ nope" });
    expect(by(await runChecks(bad, { checks: ["rojo-build"] }), "rojo-build").status).toBe("failed");
  });
  it("skips rather than passes when there is nothing to check", async () => {
    const rs = await runChecks(mk({ "readme.md": "x" }));
    expect(rs.map((r) => r.status)).toEqual(["skipped", "skipped", "skipped"]);
  });
  it("reports 'skipped' when a tool is not installed", async () => {
    const none = new Toolchain([tmpDir()]);
    const r = await runChecks(mk({ "src/a.luau": "print(1)" }), { checks: ["luau-syntax"], toolchain: none });
    expect(by(r, "luau-syntax")).toMatchObject({ status: "skipped", summary: "lune is not installed." });
  });
  it.skipIf(!hasLune)("syntax-checks the UI generator's full output, including the embedded runtime script", async () => {
    const spec = JSON.parse(fs.readFileSync(new URL("../examples/shop-ui.spec.json", import.meta.url), "utf8"));
    const g = generateLuau(spec);
    const project = mk({ "src/build.luau": g.buildScript, "src/runtime.client.luau": g.runtimeScript! });
    const r = by(await runChecks(project, { checks: ["luau-syntax"] }), "luau-syntax");
    expect(r.findings).toEqual([]);
    expect(r.status).toBe("passed");
  });
  it("does not search the project directory for tools (untrusted rokit.toml)", async () => {
    const root = tmpDir();
    fs.writeFileSync(path.join(root, "rokit.toml"), '[tools]\nrojo = "evil/evil@1.0.0"\n');
    expect(defaultToolchain(root)).toBeDefined();
    // the toolchain's directories never include the project root
    expect(JSON.stringify((defaultToolchain(root) as unknown as { dirs: string[] }).dirs)).not.toContain(root);
  });
});
