// Renders build/icon.svg to PNGs with Electron (no extra dependencies) and builds build/icon.icns with iconutil.
// Usage: node_modules/.bin/electron build/make-icon.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const dir = __dirname;
  const svg = fs.readFileSync(path.join(dir, "icon.svg"), "utf8");
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL("data:text/html," + encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", '<svg width="1024" height="1024" ')}</body></html>`));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  const master = path.join(dir, "icon-1024.png");
  fs.writeFileSync(master, img.toPNG());
  const set = path.join(dir, "icon.iconset");
  fs.rmSync(set, { recursive: true, force: true });
  fs.mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const px = s * scale;
      execFileSync("/usr/bin/sips", ["-z", String(px), String(px), master, "--out", path.join(set, `icon_${s}x${s}${scale === 2 ? "@2x" : ""}.png`)], { stdio: "ignore" });
    }
  }
  execFileSync("/usr/bin/iconutil", ["-c", "icns", set, "-o", path.join(dir, "icon.icns")]);
  fs.rmSync(set, { recursive: true, force: true });
  console.log("icon.icns written");
  app.quit();
});
