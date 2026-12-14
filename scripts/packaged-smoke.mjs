#!/usr/bin/env node
// Acceptance test for the PACKAGED macOS app. Launches the real OpenForge.app executable with an
// isolated data directory, drives it over the Chrome DevTools protocol, and writes a JSON report.
// Usage: node scripts/packaged-smoke.mjs <path/to/OpenForge.app> <project-dir> <out-dir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [appArg, fixtureDir, outDir] = process.argv.slice(2);
const appPath = appArg ? path.resolve(appArg) : appArg;
if (!appPath || !fixtureDir || !outDir) { console.error("usage: packaged-smoke.mjs <OpenForge.app> <project-dir> <out-dir>"); process.exit(2); }
// A .app bundle on macOS; the unpacked executable on Windows and Linux.
const exe = appPath.endsWith(".app") ? path.join(appPath, "Contents/MacOS/OpenForge") : appPath;
const appRoot = appPath.endsWith(".app") ? appPath : path.dirname(appPath);
const EXTRA_ARGS = (process.env.OPENFORGE_SMOKE_ARGS ?? "").split(" ").filter(Boolean);
const home = path.join(outDir, "openforge-home");
const PORT = 9333;
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(path.join(outDir, "electron-profile"), { recursive: true, force: true });
// Work on a fresh copy so repeated runs never see assets left behind by earlier ones.
const projectDir = path.join(outDir, "project");
fs.rmSync(projectDir, { recursive: true, force: true });
fs.cpSync(fixtureDir, projectDir, { recursive: true, filter: (src) => !src.includes(".openforge") });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { app: appPath, steps: [] };
const skip = (name, why) => { report.steps.push({ name, ok: true, skipped: why }); console.log(`SKIP  ${name} — ${why}`); };
const step = (name, ok, detail) => { report.steps.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); };

function launch() {
  const env = { ...process.env, OPENFORGE_HOME: home, OPENFORGE_PROVIDERS: path.join(home, "providers.json"), OPENFORGE_KEY_ANTHROPIC: "sk-ant-smoke-test-not-a-real-key" };
  delete env.ELECTRON_RUN_AS_NODE;
  // Its own profile folder, so a copy of OpenForge the user has open does not hold the single-instance lock.
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(outDir, "electron-profile")}`, ...EXTRA_ARGS], { env, stdio: "ignore" });
  return child;
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find((t) => t.type === "page" && t.url.includes("renderer/index.html"));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pending = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
        const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const evalJs = async (expr) => {
          const r = await send("Runtime.evaluate", { expression: `(async()=>{try{return {ok:true,v:await (${expr})}}catch(e){return {ok:false,m:String(e&&e.message||e)}}})()`, awaitPromise: true, returnByValue: true });
          const v = r.result?.result?.value;
          if (!v?.ok) throw new Error(v?.m ?? JSON.stringify(r.result?.exceptionDetails ?? r));
          return v.v;
        };
        const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(r.result.data, "base64")); };
        const quit = async () => {
          // Browser.close exists only on the browser-level endpoint, not on a page target.
          const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
          const b = new WebSocket(v.webSocketDebuggerUrl);
          await new Promise((res, rej) => { b.onopen = res; b.onerror = rej; });
          b.send(JSON.stringify({ id: 1, method: "Browser.close" }));
          await sleep(300);
        };
        return { evalJs, shot, quit, ws };
      }
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error("main window never appeared");
}
const nav = (c, label) => c.evalJs(`[...document.querySelectorAll("nav button")].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
const waitExit = (child) => new Promise((r) => { if (child.exitCode !== null) r(); else child.on("exit", r); });

let child = launch();
try {
  const c = await connect();
  await sleep(1200);
  const title = await c.evalJs("document.title");
  step("main window loads", title === "OpenForge", `title=${title}`);
  await c.shot("01-dashboard");

  const info = await c.evalJs("window.openforge.appInfo()");
  step("running the packaged build", info.packaged === true && info.execPath.startsWith(appRoot), `execPath=${info.execPath.replace(process.env.HOME, "~")} v${info.version}`);
  step("bundled gateway present", !!info.gatewayScript && fs.existsSync(info.gatewayScript), info.gatewayScript?.replace(process.env.HOME, "~"));
  step("data directory is isolated for the test", info.dataDir === home, info.dataDir);

  const dash = await c.evalJs(`window.openforge.openProjectAt(${JSON.stringify(projectDir)}, true)`);
  step("open a project", !!dash.project && dash.root === fs.realpathSync(projectDir), dash.project?.name);

  const probe = await c.evalJs("window.openforge.probeGateway()");
  step("backend: bundled MCP gateway starts and lists tools", probe.tools.length >= 25, `${probe.tools.length} tools, ${probe.resources.length} resources`);

  const checks = await c.evalJs("window.openforge.runProjectChecks()");
  const summary = checks.map((x) => `${x.name}:${x.status}`).join(" ");
  const ran = checks.filter((x) => x.status === "passed" || x.status === "failed");
  if (ran.length === 0 && checks.every((x) => x.status === "skipped")) skip("real QA operation (Luau/Rojo checks)", "no Luau tools on this machine");
  else step("real QA operation (Luau/Rojo checks)", ran.length > 0 && checks.every((x) => x.status !== "error"), summary);
  await nav(c, "QA Center"); await sleep(400);
  await c.shot("02-qa");

  // ---- Studio bridge inside the packaged app, driven by the real plugin code under Lune ----
  const st = await c.evalJs("window.openforge.studioStatus()");
  step("Studio bridge is listening", st.port > 0 && !st.error, `port=${st.port}`);
  // The plugin is built with Rojo at package time; a build machine without it ships none.
  if (st.pluginBundled) step("Studio plugin is bundled", true);
  else skip("Studio plugin is bundled", "built without Rojo");
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const haveLune = await new Promise((r) => spawn("lune", ["--version"], { cwd: repo, stdio: "ignore" }).on("error", () => r(false)).on("exit", (c) => r(c === 0)));
  if (!haveLune) skip("agent change approval through the Studio bridge", "lune is not installed");
  else {
  const plugin = spawn("lune", ["run", "integrations/roblox-plugin/run-in-lune", "--", String(st.port), st.pairingCode], { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise((res, rej) => { plugin.stdout.on("data", (d) => String(d).includes("ready") && res()); plugin.on("exit", (code) => rej(new Error(`plugin exited ${code}`))); });
    const bridge = JSON.parse(fs.readFileSync(path.join(home, "bridge.json"), "utf8"));
    const agent = async (route, body) => (await fetch(`http://127.0.0.1:${bridge.port}${route}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${bridge.agentToken}`, "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
    const rec = await agent("/v1/agent/request", { op: "instance.create", args: { parentPath: "Workspace/Map", className: "Part", name: "Vault" }, requester: "claude-code", waitMs: 0 });
    await nav(c, "Roblox Studio"); await sleep(1500); await c.shot("03a-approval-pending");
    const pending = await c.evalJs("window.openforge.studioStatus()");
    step("agent change waits for approval", rec.state === "requested" && pending.ops[0].state === "requested" && pending.sessions.length === 1, pending.ops[0].summary);
    await c.evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent === "Approve").click()`);
    const after = await agent(`/v1/agent/requests/${rec.id}?waitMs=10000`);
    step("approve button executes and verifies the change", after.state === "verified", after.state);
    await sleep(1200); await c.shot("03b-approval-done");
  } finally { plugin.kill(); }
  }

  await nav(c, "UI Builder"); await sleep(1200);
  const designed = await c.evalJs(`document.querySelector('[aria-label="UI preview"]')?.textContent ?? ""`);
  step("UI Builder opens on a designed screen", designed.includes("Item Shop") && designed.includes("Royal Crown"), `${designed.length} characters in the preview`);
  await c.shot("05-ui-builder");

  for (const section of ["Scene Builder", "Animation Builder"]) {
    await nav(c, section); await sleep(600);
    await c.evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent === "Generate Luau").click()`);
    await sleep(800);
    const code = await c.evalJs(`document.querySelector("main pre")?.textContent ?? ""`);
    step(`${section} generates Luau`, code.includes("Generated by OpenForge"), `${code.length} characters`);
    await c.shot(`05-${section.toLowerCase().replace(" ", "-")}`);
  }

  await nav(c, "AI Studio"); await sleep(400);
  const job = await c.evalJs(`window.openforge.generate("packaged smoke icon", "1:1", 128, 1)`);
  let done;
  for (let i = 0; i < 40; i++) { const jobs = await c.evalJs("window.openforge.jobs()"); done = jobs.find((j) => j.id === job.id); if (done && ["succeeded", "failed", "cancelled"].includes(done.status)) break; await sleep(250); }
  const assets = await c.evalJs("window.openforge.listAssets()");
  step("AI Studio generates and stores an asset (mock provider)", done?.status === "succeeded" && assets.length === 1 && assets[0].synthetic === true, `${assets[0]?.provider}`);
  await sleep(400); await c.shot("03-studio");

  await c.evalJs(`window.openforge.setPrefs({ theme: "light", activeSection: "studio", notifications: false })`);
  const win = await c.evalJs("({w: innerWidth, h: innerHeight})");
  step("settings written", true, `theme=light section=studio (window ${win.w}x${win.h})`);
  await c.quit();
  await waitExit(child);
  step("quit", child.exitCode === 0 || child.exitCode === null, `exit=${child.exitCode}`);

  // ---- relaunch with the same data directory ----
  child = launch();
  const c2 = await connect();
  await sleep(1500);
  const prefs = await c2.evalJs("window.openforge.getPrefs()");
  step("settings persisted across restart", prefs.theme === "light" && prefs.activeSection === "studio" && prefs.notifications === false, JSON.stringify(prefs));
  const theme = await c2.evalJs("document.documentElement.dataset.theme");
  step("theme applied on relaunch", theme === "light", `data-theme=${theme}`);
  const d2 = await c2.evalJs("window.openforge.dashboard()");
  step("last project reopened and data intact", d2.project?.name === dash.project.name && d2.assets === 1, `assets=${d2.assets}`);
  const active = await c2.evalJs(`document.querySelector('nav button[aria-current="page"]')?.textContent`);
  step("last section restored", active === "AI Studio", active);
  await c2.shot("04-relaunch");

  // ---- providers: saved through the app, then used for real where this machine can ----
  const comfyDir = path.join(os.homedir(), "ComfyUI");
  const haveComfy = fs.existsSync(path.join(comfyDir, "main.py")) && fs.existsSync(path.join(comfyDir, ".venv"));
  const ollama = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).then((j) => j.models?.map((m) => m.name) ?? [], () => []);
  const config = {
    connections: [{ id: "anthropic", preset: "anthropic" }, ...(ollama[0] ? [{ id: "ollama", preset: "ollama", textModel: ollama[0] }] : [])],
    ...(haveComfy ? { comfyui: { baseUrl: "http://127.0.0.1:8188", installDir: comfyDir } } : {}),
  };
  const settings = await c2.evalJs(`window.openforge.saveProviderSettings(${JSON.stringify(config)})`);
  const texts = await c2.evalJs("window.openforge.textModels()");
  step("providers save and load in the packaged app", settings.presets.length >= 7 && texts.some((m) => m.id === "anthropic" && m.model === "claude-opus-5-5"), texts.map((m) => `${m.id}:${m.model}`).join(" "));
  await nav(c2, "Settings"); await sleep(800);
  await c2.shot("06-settings");
  await nav(c2, "UI Builder"); await sleep(800);
  step("builders offer Describe it", await c2.evalJs(`!!document.querySelector('textarea[aria-label="Description"]')`));
  await nav(c2, "Connect"); await sleep(1500);
  const agents = await c2.evalJs("window.openforge.connections(true)");
  step("Connect page detects agents (read only)", agents.length === 3 && await c2.evalJs(`document.body.innerText.includes("Connect Roblox Studio")`), agents.map((a) => `${a.id}:${a.available ? "found" : "missing"}`).join(" "));
  await c2.shot("10-connect");
  await nav(c2, "Animation Builder"); await sleep(800);
  await c2.evalJs(`(() => { const el = document.querySelector('[aria-label="Motion library"]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set; set.call(el, "run"); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await sleep(500);
  await c2.evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent === "Generate Luau").click()`);
  await sleep(1200);
  const motion = await c2.evalJs(`document.querySelector("main pre")?.textContent ?? ""`);
  step("motion library loads and generates a smoothed animation", motion.includes('"run"') && (motion.match(/time = /g)?.length ?? 0) > 15, `${motion.match(/time = /g)?.length ?? 0} frames`);
  await c2.shot("09-animation");
  const draftStep = "draft a designed screen from a description (local model)";
  if (!ollama[0]) skip(draftStep, "no Ollama model on this machine");
  else {
    try {
      const d = await c2.evalJs(`window.openforge.draftSpec("ui", "A potion shop for a wizard game", "ollama")`);
      const v = await c2.evalJs(`window.openforge.uiValidate(${JSON.stringify(d.json)})`);
      step(draftStep, v.ok === true, `${d.model}, ${v.nodeCount} nodes, ${d.attempts} attempt(s)`);
    } catch (e) { step(draftStep, false, e.message.slice(0, 300)); }
  }
  if (!haveComfy) skip("real image through local ComfyUI", "no ComfyUI in ~/ComfyUI");
  else {
    const job = await c2.evalJs(`window.openforge.generate("a golden treasure chest", "1:1", 768, 1, "comfyui", "icon")`);
    let done;
    for (let i = 0; i < 1500; i++) { done = (await c2.evalJs("window.openforge.jobs()")).find((j) => j.id === job.id); if (done && ["succeeded", "failed", "cancelled"].includes(done.status)) break; await sleep(500); }
    const asset = (await c2.evalJs("window.openforge.listAssets()")).find((a) => a.provider === "comfyui");
    step("real image through local ComfyUI (app starts it)", done?.status === "succeeded" && asset?.synthetic === false, done?.error ?? `${asset?.width}x${asset?.height}`);
    if (asset) {
      try {
        const [cut] = await c2.evalJs(`window.openforge.processAsset(${JSON.stringify(asset.id)}, "cutout")`);
        step("transparent cut-out of the real render", cut?.derivedFrom === asset.id, `${cut.width}x${cut.height}`);
        const maps = await c2.evalJs(`window.openforge.processAsset(${JSON.stringify(asset.id)}, "texture")`);
        step("texture maps from the real render", maps.length === 3, maps.map((m) => m.tags.at(-1)).join(" "));
      } catch (e) { step("image tools on the real render", false, e.message.slice(0, 200)); }
    }
    await nav(c2, "Asset Library"); await sleep(1500);
    await c2.shot("08-library");
    await nav(c2, "AI Studio"); await sleep(1500);
    await c2.shot("07-comfyui");
  }
  await c2.quit();
  await waitExit(child);
} catch (e) {
  step("harness", false, e.message);
  child.kill();
}
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
const failed = report.steps.filter((s) => !s.ok).length;
console.log(failed ? `\n${failed} step(s) FAILED` : "\nALL STEPS PASSED");
process.exit(failed ? 1 : 0);
