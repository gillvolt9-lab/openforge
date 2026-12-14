// Builds everything the desktop app needs: main (ESM), preload (CJS), the standalone MCP gateway
// (ESM, runs under Node or Electron-as-Node), shipped assets, and the renderer (Vite).
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, "../..");
const r = (...p) => path.join(root, ...p);

// ESM bundles may contain CJS dependencies that call require(); give them a real one.
const banner = { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' };
const metafiles = [];
const esm = { metafile: true, bundle: true, platform: "node", target: "node22", format: "esm", sourcemap: true, banner, logLevel: "warning" };

fs.rmSync(r("out"), { recursive: true, force: true });
metafiles.push((await build({ ...esm, entryPoints: [r("src/main/main.ts")], outfile: r("out/main/main.mjs"), external: ["electron"] })).metafile);
// The sandboxed preload may only require() electron, so it is CJS and gets no banner.
await build({ bundle: true, platform: "node", target: "node22", format: "cjs", sourcemap: true, logLevel: "warning", external: ["electron"], entryPoints: [r("src/main/preload.ts")], outfile: r("out/main/preload.cjs") });
metafiles.push((await build({ ...esm, entryPoints: { stdio: path.join(repo, "servers/gateway/src/stdio.ts"), http: path.join(repo, "servers/gateway/src/http.ts") }, outdir: r("out/gateway"), outExtension: { ".js": ".mjs" } })).metafile);

// Assets referenced as new URL("../assets/<file>", import.meta.url) from out/main/main.mjs resolve to out/assets/.
fs.mkdirSync(r("out/assets"), { recursive: true });
for (const pkg of ["checks", "model-tools"]) {
  const dir = path.join(repo, "packages", pkg, "assets");
  for (const f of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir, f), r("out/assets", f));
}
fs.mkdirSync(r("out/resources"), { recursive: true });
fs.copyFileSync(path.join(repo, "rokit.toml"), r("out/resources/rokit.toml"));
fs.cpSync(path.join(repo, "examples"), r("out/resources/examples"), { recursive: true });
// The Studio plugin needs Rojo; without it the app still builds and says the plugin is not bundled.
try {
  fs.mkdirSync(r("out/resources/plugin"), { recursive: true });
  execFileSync("rojo", ["build", path.join(repo, "integrations/roblox-plugin/default.project.json"), "-o", r("out/resources/plugin/OpenForge.rbxm")], { cwd: repo, stdio: "pipe" });
} catch (e) {
  console.warn(`WARNING: Studio plugin not bundled (rojo failed: ${e.message.split("\n")[0]})`);
}
// The Blender add-on is one file; Blender installs a .py directly.
fs.mkdirSync(r("out/resources/blender"), { recursive: true });
fs.copyFileSync(path.join(repo, "integrations/blender-addon/openforge/__init__.py"), r("out/resources/blender/openforge.py"));
await viteBuild({ configFile: r("vite.config.ts"), logLevel: "warning" });
// Licence notices for every third-party package actually bundled (renderer deps listed explicitly).
const roots = new Set();
for (const m of metafiles) for (const input of Object.keys(m.inputs)) {
  const last = input.lastIndexOf("node_modules/");
  if (last < 0) continue;
  const rest = input.slice(last + "node_modules/".length).split("/");
  const name = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
  roots.add(path.resolve(process.cwd(), input.slice(0, last), "node_modules", name));
}
for (const name of ["react", "react-dom", "scheduler", "tailwindcss"]) {
  const store = path.join(repo, "node_modules/.pnpm");
  const dir = fs.readdirSync(store).find((d) => d.startsWith(`${name}@`));
  if (dir) roots.add(path.join(store, dir, "node_modules", name));
}
const notices = new Map();
for (const dir of roots) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(f));
  notices.set(`${pkg.name}@${pkg.version}`, { license: pkg.license ?? "UNKNOWN", text: file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : "(no licence file in the package)" });
}
const sorted = [...notices].sort(([a], [b]) => a.localeCompare(b));
fs.writeFileSync(r("out/resources/THIRD_PARTY_NOTICES.txt"),
  "OpenForge bundles the following third-party software. Electron and Chromium notices ship in the app as LICENSE files from Electron.\n\n" +
  sorted.map(([id, n]) => `==== ${id} (${n.license}) ====\n${n.text}\n`).join("\n"));
const bad = sorted.filter(([, n]) => !/^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|Unlicense)$/.test(n.license));
console.log(`licences: ${sorted.length} bundled packages; non-permissive or unknown: ${bad.map(([id, n]) => `${id}:${n.license}`).join(", ") || "none"}`);
console.log("built:", fs.readdirSync(r("out")).join(", "));
