import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, session, shell, crashReporter, type MenuItemConstructorOptions } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openforgeHome } from "@openforge/providers";
import type { AppInfo, InvokeApi, PrefsView } from "../shared/api.js";
import { ASSET_OPERATIONS } from "@openforge/generation-engine";
import { z } from "zod";
import { CLIENTS, connect, connectPlan, disconnect } from "./connect.js";
import { API_METHODS } from "../shared/api.js";
import { isSection, SECTIONS } from "../shared/sections.js";
import { PrefsStore, RendererPrefs } from "./prefs.js";
import { isTrustedSender, sanitizeForLog } from "./security.js";
import { Service } from "./service.js";
import { StudioHost, studioAuditWriter } from "./studio.js";

const here = path.dirname(fileURLToPath(import.meta.url)); // …/out/main
const outDir = path.resolve(here, "..");
const dataDir = openforgeHome();
const logsDir = path.join(dataDir, "logs");
const rendererIndex = path.join(outDir, "renderer/index.html");
const DEV_URL = process.env.OPENFORGE_RENDERER_URL;

app.setName("OpenForge");
const prefs = new PrefsStore(path.join(dataDir, "desktop.json"));
let service: Service;
let studio: StudioHost;
let mainWindow: BrowserWindow | null = null;

// ---------- error handling (sanitised, local only) ----------
function logCrash(kind: string, err: unknown): string {
  fs.mkdirSync(logsDir, { recursive: true });
  const text = sanitizeForLog(`${new Date().toISOString()} ${kind}\n${err instanceof Error ? err.stack ?? err.message : String(err)}\n`, os.homedir());
  const file = path.join(logsDir, `crash-${Date.now()}.log`);
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
}
process.on("uncaughtException", (err) => {
  const file = logCrash("uncaughtException", err);
  dialog.showErrorBox("OpenForge hit an unexpected error", `${err.message}\n\nA sanitised log (no project contents) was written to:\n${file}`);
});
process.on("unhandledRejection", (err) => { logCrash("unhandledRejection", err); });
// Minidumps stay on this machine; nothing is uploaded.
crashReporter.start({ uploadToServer: false, compress: true });

// ---------- IPC ----------
const navigate = (section: string) => { if (isSection(section)) mainWindow?.webContents.send("openforge:navigate", section); };

function buildHandlers(): InvokeApi {
  const info = async (): Promise<AppInfo> => ({
    name: app.getName(), version: app.getVersion(), packaged: app.isPackaged, platform: process.platform, arch: process.arch,
    electron: process.versions.electron ?? "", node: process.versions.node, dataDir, logsDir, gatewayScript: service.gatewayScript(), execPath: process.execPath,
  });
  const view = (): PrefsView => { const p = prefs.get(); return { theme: p.theme, activeSection: p.activeSection, notifications: p.notifications }; };
  return {
    dashboard: () => service.dashboard(),
    recentProjects: () => service.recentProjects(),
    openProject: async () => {
      const r = await dialog.showOpenDialog(mainWindow!, { title: "Open or create an OpenForge project folder", message: "Choosing a folder creates a .openforge directory in it. Nothing else is modified.", properties: ["openDirectory", "createDirectory"] });
      if (!r.canceled && r.filePaths[0]) await service.open(r.filePaths[0], true);
      return service.dashboard();
    },
    openProjectAt: async (root, init) => { await service.open(String(root), Boolean(init)); return service.dashboard(); },
    listFiles: (rel) => service.listFiles(String(rel)),
    readFile: (rel) => service.readFile(String(rel)),
    listAssets: () => service.listAssets(),
    assetThumb: (id) => service.assetThumb(String(id)),
    setApproval: (id, s) => service.setApproval(String(id), s),
    generate: (p, a, s, c, id, preset) => service.generate(String(p), String(a), Number(s), Number(c), id ? String(id) : undefined, preset ? String(preset) : undefined),
    generateModel: (p, t) => service.generateModel(String(p), Number(t)),
    modelMesh: (id) => service.modelMesh(String(id)),
    cleanupModel: (id, t) => service.cleanupModel(String(id), t === null ? null : Number(t)),
    blender: () => service.blender(),
    jobs: () => service.jobs(),
    cancelJob: (id) => service.cancelJob(String(id)),
    events: (n) => service.events(Math.min(Number(n) || 50, 500)),
    gatewaySnippets: (allow) => service.gatewaySnippets(String(allow)),
    probeGateway: () => service.probeGateway(),
    toolchain: () => service.toolchain(),
    runQa: () => service.runQa(),
    qaRuns: () => service.qaRuns(),
    runProjectChecks: () => service.runProjectChecks(),
    listTasks: () => service.listTasks(),
    createTask: (t, d) => service.createTask(String(t), String(d)),
    taskContext: (id) => service.taskContext(String(id)),
    forceReleaseTask: (id) => service.forceReleaseTask(String(id)),
    uiDesign: (screen, theme) => service.uiDesign(String(screen), String(theme)),
    uiValidate: (j) => service.uiValidate(String(j)),
    uiGenerate: (j) => service.uiGenerate(String(j)),
    uiSave: (n, j, o) => service.uiSave(String(n), String(j), Boolean(o)),
    getProfile: () => service.getProfile(),
    updateProfile: (e) => service.updateProfile(e),
    addReference: async (kind, tags, note) => {
      const r = await dialog.showOpenDialog(mainWindow!, { title: "Choose a reference image", properties: ["openFile"], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }] });
      const file = r.filePaths[0];
      if (r.canceled || !file) return null;
      return service.addReferenceBytes(fs.readFileSync(file), path.extname(file), kind, tags.map(String), String(note));
    },
    removeReference: (id) => service.removeReference(String(id)),
    refThumb: (id) => service.refThumb(String(id)),
    providerSettings: () => service.providerSettings(),
    saveProviderSettings: (c) => service.saveProviderSettings(c),
    setApiKey: (a, k) => service.setApiKey(String(a), String(k)),
    textModels: () => service.textModels(),
    connections: (w) => service.connections(Boolean(w)),
    connectClient: async (id, w) => {
      const client = z.enum(CLIENTS).parse(id);
      const server = service.gatewayServer(Boolean(w));
      const r = await dialog.showMessageBox(mainWindow!, { type: "question", buttons: ["Cancel", "Connect"], defaultId: 1, cancelId: 0, message: `Connect ${client} to OpenForge?`, detail: `${connectPlan(client)}\n\nThe agent will be able to ${w ? "read the open project and write inside its .openforge folder" : "read the open project"}. Changes to Roblox Studio still need your approval.` });
      return r.response === 1 ? connect(client, server) : null;
    },
    disconnectClient: async (id) => disconnect(z.enum(CLIENTS).parse(id)),
    generateAudio: (p, k, s) => service.generateAudio(String(p), k === "music" ? "music" : "sfx", typeof s === "number" ? s : null),
    enhancePrompt: (p) => service.enhancePrompt(z.string().min(1).max(1000).parse(p)),
    uploadToRoblox: async (id) => {
      await service.robloxAccount(); // say what is missing before asking to upload
      const rec = await service.assetInfo(String(id));
      const r = await dialog.showMessageBox(mainWindow!, {
        type: "warning", buttons: ["Cancel", "Upload"], defaultId: 0, cancelId: 0,
        message: "Upload this asset to your Roblox account?",
        detail: `${rec.prompt.slice(0, 120)}\n${rec.format.toUpperCase()}, ${(rec.bytes / 1024).toFixed(0)} KB\n\nIt goes to Roblox moderation and counts against your upload quota. OpenForge cannot delete it for you.`,
      });
      return r.response === 1 ? service.uploadToRoblox(String(id)) : null;
    },
    processAsset: (id, op) => service.processAsset(String(id), z.enum(ASSET_OPERATIONS).parse(op)),
    listModels: (id) => service.listModels(String(id)),
    draftSpec: (kind, description, id) => service.draftSpec(z.enum(["ui", "ui-freeform", "scene", "animation"]).parse(kind), z.string().min(3).max(4000).parse(description), String(id)),
    deleteApiKey: (a) => service.deleteApiKey(String(a)),
    testProvider: (id) => service.testProvider(String(id)),
    appInfo: info,
    getPrefs: async () => view(),
    setPrefs: async (partial) => { prefs.patch(RendererPrefs.parse(partial)); applyTheme(); return view(); },
    installToolchain: async () => {
      const r = await dialog.showMessageBox(mainWindow!, {
        type: "question", buttons: ["Download and install", "Cancel"], defaultId: 1, cancelId: 1,
        message: "Install the Roblox toolchain?",
        detail: "Rokit will download Rojo 7.7.1, Lune 0.11.2 and Selene 0.33.0 from GitHub releases into your user toolchain folder. Nothing is installed inside your projects.",
      });
      if (r.response !== 0) return { ok: false, message: "Cancelled." };
      return service.installToolchain();
    },
    revealDataDir: async () => { fs.mkdirSync(dataDir, { recursive: true }); void shell.openPath(dataDir); },
    setTags: (id, tags) => service.setTags(String(id), tags.map(String)),
    importAssets: async () => {
      const r = await dialog.showOpenDialog(mainWindow!, { title: "Import assets", properties: ["openFile", "multiSelections"], filters: [{ name: "Assets", extensions: ["png", "jpg", "jpeg", "webp", "glb", "gltf", "obj", "fbx", "mp3", "ogg", "wav"] }] });
      return r.canceled ? { imported: 0, duplicates: 0, errors: [] } : service.importFiles(r.filePaths);
    },
    exportAsset: async (id) => {
      const r = await dialog.showOpenDialog(mainWindow!, { title: "Export to folder", properties: ["openDirectory", "createDirectory"] });
      return r.canceled || !r.filePaths[0] ? null : service.exportAsset(String(id), r.filePaths[0]);
    },
    regenerate: (id) => service.regenerate(String(id)),
    buildGenerate: (k, j) => service.buildGenerate(k === "animation" ? "animation" : "scene", String(j)),
    buildSave: (k, n, j, o) => service.buildSave(k, String(n), String(j), Boolean(o)),
    reopenTask: (id) => service.reopenTask(String(id)),
    agentProfiles: () => service.agentProfiles(),
    studioScriptSource: (id) => studio.scriptSource(String(id)),
    importInbox: () => service.importInbox(),
    saveBlenderAddon: async () => {
      const r = await dialog.showSaveDialog(mainWindow!, { title: "Save the OpenForge Blender add-on", defaultPath: "openforge.py" });
      if (r.canceled || !r.filePath) return null;
      fs.copyFileSync(path.join(outDir, "resources/blender/openforge.py"), r.filePath);
      return r.filePath;
    },
    studioStatus: async () => studio.status(),
    studioApprove: async (id) => { studio.approve(String(id)); return studio.status(); },
    studioDeny: async (id) => { studio.deny(String(id)); return studio.status(); },
    studioNewCode: async () => { studio.newCode(); return studio.status(); },
    studioInstallPlugin: async () => {
      const exists = studio.status().pluginInstalled;
      const r = await dialog.showMessageBox(mainWindow!, {
        type: "question", buttons: [exists ? "Replace" : "Install", "Cancel"], defaultId: 1, cancelId: 1,
        message: exists ? "Replace the installed OpenForge Studio plugin?" : "Install the OpenForge Studio plugin?",
        detail: `Copies OpenForge.rbxm to ${studio.installedPluginPath()}. Studio loads it the next time it starts.`,
      });
      if (r.response !== 0) return { ok: false, message: "Cancelled." };
      try { return { ok: true, message: `Installed to ${studio.installPlugin()}. Restart Roblox Studio to load it.` }; } catch (e) { return { ok: false, message: (e as Error).message }; }
    },
  };
}

// ---------- window ----------
function applyTheme() {
  nativeTheme.themeSource = prefs.get().theme;
}

function createWindow() {
  const saved = prefs.get().window;
  const win = new BrowserWindow({
    x: saved?.x, y: saved?.y, width: saved?.width ?? 1360, height: saved?.height ?? 860, minWidth: 1000, minHeight: 640,
    backgroundColor: "#16171a", title: "OpenForge", show: false,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true },
  });
  if (saved?.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  const saveBounds = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    prefs.patch({ window: { ...b, maximized: win.isMaximized() } });
  };
  win.on("resized", saveBounds); win.on("moved", saveBounds); win.on("close", saveBounds);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isTrustedSender(url, { fileUrl: pathToFileURL(rendererIndex).href, devUrl: DEV_URL })) e.preventDefault();
  });
  win.webContents.on("render-process-gone", (_e, d) => {
    const f = logCrash("render-process-gone", new Error(d.reason));
    void dialog.showMessageBox(win, { type: "error", message: "The OpenForge window crashed.", detail: `Reason: ${d.reason}. Log: ${f}`, buttons: ["Reload"] }).then(() => win.reload());
  });
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });
  if (DEV_URL) void win.loadURL(DEV_URL); else void win.loadFile(rendererIndex);
  mainWindow = win;
  return win;
}

// ---------- menu ----------
function buildMenu() {
  const mac = process.platform === "darwin";
  const goItems: MenuItemConstructorOptions[] = SECTIONS.slice(0, 9).map((s, i) => ({ label: s.label, accelerator: `CmdOrCtrl+${i + 1}`, click: () => navigate(s.id) }));
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{
      label: app.getName(),
      submenu: [
        { role: "about" as const },
        { type: "separator" as const },
        { label: "Preferences…", accelerator: "Cmd+,", click: () => navigate("settings") },
        { type: "separator" as const },
        { role: "services" as const }, { type: "separator" as const },
        { role: "hide" as const }, { role: "hideOthers" as const }, { role: "unhide" as const }, { type: "separator" as const },
        { role: "quit" as const },
      ],
    }] : []),
    { label: "File", submenu: [
      { label: "Open Project…", accelerator: "CmdOrCtrl+O", click: async () => { await handlers.openProject(); navigate("dashboard"); mainWindow?.webContents.reload(); } },
      { label: "New Window", accelerator: "CmdOrCtrl+N", click: () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else mainWindow?.show(); } },
      { type: "separator" },
      ...(mac ? [{ role: "close" as const }] : [{ role: "quit" as const }]),
    ] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "Go", submenu: [...goItems, { type: "separator" }, { label: "Settings", accelerator: mac ? undefined : "Ctrl+,", click: () => navigate("settings") }] },
    { label: "View", submenu: [
      { role: "togglefullscreen" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      ...(!app.isPackaged ? [{ type: "separator" as const }, { role: "reload" as const }, { role: "toggleDevTools" as const }] : []),
    ] },
    { role: "windowMenu" },
    { role: "help", submenu: [
      { label: "Open Data Folder", click: () => void handlers.revealDataDir() },
      { label: "Show Logs in Finder", click: () => { fs.mkdirSync(logsDir, { recursive: true }); void shell.openPath(logsDir); } },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- lifecycle ----------
let handlers: InvokeApi;

// Only plain navigation is exposed through deep links; they can never trigger actions.
function handleDeepLink(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "openforge:") return;
    const section = u.hostname === "section" ? u.pathname.replace(/^\//, "") : u.hostname;
    if (isSection(section)) { if (!mainWindow) createWindow(); mainWindow?.show(); navigate(section); }
  } catch { /* ignore malformed links */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
    const link = argv.find((a) => a.startsWith("openforge://"));
    if (link) handleDeepLink(link);
  });
  app.on("open-url", (e, url) => { e.preventDefault(); handleDeepLink(url); });
  app.on("web-contents-created", (_e, contents) => { contents.on("will-attach-webview", (ev) => ev.preventDefault()); });

  void app.whenReady().then(() => {
    app.setAboutPanelOptions({ applicationName: "OpenForge", applicationVersion: app.getVersion(), copyright: "© 2026 OpenForge contributors · MIT License", credits: "Open-source AI development environment for Roblox. Provider-independent." });
    service = new Service({
      appPath: app.getAppPath(), packaged: app.isPackaged, outDir, prefs,
      notify: (title, body) => {
        if (prefs.get().notifications && Notification.isSupported() && !mainWindow?.isFocused()) new Notification({ title, body, silent: true }).show();
      },
    });
    studio = new StudioHost({
      home: dataDir, outDir,
      audit: studioAuditWriter(path.join(dataDir, "state")),
      onPending: (r) => {
        if (prefs.get().notifications && Notification.isSupported() && !mainWindow?.isFocused()) {
          const n = new Notification({ title: "Studio change awaiting approval", body: `${r.requester}: ${r.summary}`.slice(0, 140), silent: true });
          n.on("click", () => { mainWindow?.show(); navigate("roblox"); });
          n.show();
        }
      },
    });
    void studio.start();
    app.on("will-quit", () => void studio.stop());
    handlers = buildHandlers();
    applyTheme();
    session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    const expected = pathToFileURL(rendererIndex).href;
    const table = handlers as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of API_METHODS) {
      ipcMain.handle(`openforge:${name}`, async (e, ...args) => {
        if (!isTrustedSender(e.senderFrame?.url, { fileUrl: expected, devUrl: DEV_URL })) throw new Error("Untrusted IPC sender.");
        try { return await table[name]!(...args); } catch (err) { throw new Error(err instanceof Error ? err.message : String(err)); }
      });
    }
    buildMenu();
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else mainWindow?.show(); });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
