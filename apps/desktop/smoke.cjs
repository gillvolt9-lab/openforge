// Dev-only smoke test: boots the real app in an isolated HOME, drives it, and saves screenshots.
// Usage: HOME=<tmp> OPENFORGE_SMOKE_OUT=<dir> OPENFORGE_SMOKE_PROJECT=<dir> electron smoke.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
require("./out/main/main.cjs");

const out = process.env.OPENFORGE_SMOKE_OUT;
const project = process.env.OPENFORGE_SMOKE_PROJECT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const js = async (code) => { const r = await win.webContents.executeJavaScript(`(async()=>{try{return {ok:true,v:await (${code.replace(/;$/,"")})}}catch(e){return {ok:false,m:String(e&&e.message||e)}}})()`); if (!r.ok) throw new Error("page: " + r.m); return r.v; };
  const shot = async (name) => { await sleep(500); fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const nav = (label) => js(`[...document.querySelectorAll("nav button")].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  const log = [];
  try {
    await js(`window.openforge.openProjectAt(${JSON.stringify(project)}, true)`);
    await js(`window.openforge.updateProfile({ summary: "Dark charcoal surfaces with gold accents.", palette: [{name:"Gold", hex:"#D4A24C", role:"accent"}], negativeConstraints: ["neon"] })`);
    await js(`window.openforge.generate("dark charcoal and gold inventory icon", "1:1", 256, 2)`);
    await js(`window.openforge.generateModel("bank vault door", 5000)`);
    await js(`window.openforge.createTask("Bank robbery: vault door", "Implement the vault interaction")`);
    await sleep(1800);
    const shots = [["Dashboard","dashboard"],["Projects","projects"],["AI Studio","studio"],["Asset Library","assets"],["UI Builder","ui"],["3D Builder","3d"],["Task Manager","tasks"],["Settings","settings"]];
    for (const [label, name] of shots) { await nav(label); await shot(name); }
    await nav("3D Builder"); await sleep(1500);
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Clean up with Blender")).click()`);
    await sleep(9000); await shot("3d-cleanup");
    await nav("QA Center"); await sleep(500);
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Check project")).click()`);
    await sleep(12000); await shot("qa-checks");
    await nav("UI Builder"); await sleep(1200);
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent === "Generate Luau").click()`);
    await sleep(800); await shot("ui-generated");
    await nav("MCP Servers"); await sleep(300);
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent === "Probe gateway").click()`);
    await sleep(2500); await shot("mcp");
    await nav("Integrations"); await sleep(3000); await shot("integrations");
    await nav("Roblox Studio"); await shot("not-implemented");
    log.push("OK");
  } catch (e) { log.push("ERR " + e.message + " " + (e.stack||"")); }
  fs.writeFileSync(path.join(out, "smoke.log"), log.join("\n"));
  app.quit();
});
