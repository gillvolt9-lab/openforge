import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runChecks } from "@openforge/checks";
import { EventLog, Project } from "@openforge/core";
import { buildWorkspace, type Workspace } from "@openforge/gateway";
import { blenderCleanup, extractMesh, findBlender } from "@openforge/model-tools";
import { toolchainDir, toolEnv } from "@openforge/checks";
import { comfyPython, defaultCredentialStore, listModels, loadProviderConfig, openforgeHome, PRESETS, saveProviderConfig, testAccount, uploadToRoblox, ProviderConfigFile, type Connection } from "@openforge/providers";
import { designScreen, draftSpec, extractJson, SAMPLES, generateAnimation, generateLuau, generateScene, lintSpec, validateSpec } from "@openforge/ui-builder";
import { processAsset, type AssetOperation, type Job } from "@openforge/generation-engine";
import type { VisualReference } from "@openforge/shared-types";
import { connectionStatus, type Server } from "./connect.js";
import { PrefsStore } from "./prefs.js";
import type { AgentView, CheckView, Dashboard, GatewaySnippets, JobView, ProviderSettings, QaRun, TaskContextView, ToolchainItem, ToolView, UiResult } from "../shared/api.js";

const exec = promisify(execFile);
/** Run child Node scripts with Electron's own runtime so GUI launches do not depend on a `node` in PATH. */
const NODE = process.env.OPENFORGE_NODE ?? process.execPath;
const nodeEnv = (): Record<string, string> => ({ ...(process.env as Record<string, string>), ELECTRON_RUN_AS_NODE: "1" });
const HOME_STATE = openforgeHome();
const ACTOR = "desktop-user";

interface Active extends Workspace { project: Project; log: EventLog }

export interface ServiceEnv {
  appPath: string;
  packaged: boolean;
  /** Directory holding bundled resources (rokit.toml, examples, gateway). */
  outDir: string;
  prefs: PrefsStore;
  /** Called when a long job finishes, so the shell can raise a native notification. */
  notify?: (title: string, body: string) => void;
}

/** Application state and operations behind the IPC boundary. Runs in the Electron main process. */
export class Service {
  private ws: Active | null = null;
  private qa: QaRun[] = [];
  private ready: Promise<void> = Promise.resolve();
  /** Repo root when running from a source checkout (used for the QA runner and the gateway path). */
  readonly repoRoot: string | null;

  constructor(private readonly env: ServiceEnv) {
    const candidate = path.resolve(env.appPath, "../..");
    this.repoRoot = !env.packaged && fs.existsSync(path.join(candidate, "servers/gateway/package.json")) ? candidate : null;
    this.seedToolchain();
    const last = this.recent()[0];
    if (last && fs.existsSync(path.join(last, ".openforge/project.json"))) this.ready = this.open(last, false).catch(() => undefined);
  }

  private recent(): string[] { return this.env.prefs.get().recent; }

  /** The standalone gateway bundle that agents launch (bundled ESM; needs only Node >= 22.5). */
  gatewayScript(): string | null {
    const candidates = [
      path.join(this.env.outDir, "gateway/stdio.mjs"),
      this.repoRoot && path.join(this.repoRoot, "servers/gateway/dist/stdio.js"),
    ].filter((c): c is string => !!c).map((c) => c.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`));
    return candidates.find((c) => fs.existsSync(c)) ?? null;
  }

  /** Create ~/.openforge/toolchain/rokit.toml (pins rojo, lune, selene) if the user has none. Never overwrites. */
  private seedToolchain(): void {
    try {
      const dir = toolchainDir();
      const target = path.join(dir, "rokit.toml");
      if (fs.existsSync(target)) return;
      const src = path.join(this.env.outDir, "resources/rokit.toml");
      if (!fs.existsSync(src)) return;
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(src, target);
    } catch { /* optional convenience; the Integrations page explains what is missing */ }
  }

  /** Install the pinned Roblox toolchain with Rokit into the per-user toolchain directory (downloads binaries). */
  async installToolchain(): Promise<{ ok: boolean; message: string }> {
    this.seedToolchain();
    const dir = toolchainDir();
    const tools = ["rojo-rbx/rojo@7.7.1", "lune-org/lune@0.11.2", "Kampfkarren/selene@0.33.0"];
    try {
      await exec("rokit", ["--version"], { cwd: dir, env: toolEnv(), timeout: 10_000 });
    } catch {
      return { ok: false, message: "Rokit is not installed. Install it from https://github.com/rojo-rbx/rokit, then try again." };
    }
    try {
      for (const t of tools) await exec("rokit", ["add", t], { cwd: dir, env: toolEnv(), timeout: 180_000 });
      return { ok: true, message: "Installed rojo, lune and selene." };
    } catch (e) {
      return { ok: false, message: `Rokit failed: ${(e as Error).message.split("\n")[0]}` };
    }
  }
  recentProjects = async () => this.recent();

  private closeActive() {
    if (!this.ws) return;
    this.ws.log.close(); this.ws.tasks.close(); this.ws.usage.close();
  }

  async open(root: string, init: boolean): Promise<void> {
    const project = Project.open(root, { init });
    this.closeActive();
    const ws = await buildWorkspace(project);
    const log = new EventLog(path.join(HOME_STATE, "state", `${project.manifest.id}.sqlite`));
    this.ws = { ...ws, project, log };
    fs.mkdirSync(openforgeHome(), { recursive: true });
    fs.writeFileSync(path.join(openforgeHome(), "current-project"), project.root);
    this.env.prefs.patch({ recent: [project.root, ...this.recent().filter((p) => p !== project.root)].slice(0, 10) });
  }

  private async need(): Promise<Active> {
    await this.ready;
    if (!this.ws) throw new Error("No project is open. Open or create one on the Projects page.");
    return this.ws;
  }

  /** Rebuild providers after settings change (keeps the project open). */
  private async rebuild(): Promise<Active> {
    const ws = await this.need();
    const root = ws.project.root;
    await this.open(root, false);
    return this.need();
  }

  /** Audit helper: desktop actions go through the same requested/executed/verified trail as agents. */
  private audit<T>(ws: Active, tool: string, level: "read" | "modify", args: unknown, fn: () => T, verify?: (r: Awaited<T>) => boolean): Promise<Awaited<T>> {
    const operationId = crypto.randomUUID();
    ws.log.record({ operationId, actor: ACTOR, tool, level, state: "requested", args });
    return Promise.resolve().then(fn).then((r) => {
      ws.log.record({ operationId, actor: ACTOR, tool, level, state: "executed" });
      if (verify) ws.log.record({ operationId, actor: ACTOR, tool, level, state: verify(r as Awaited<T>) ? "verified" : "failed" });
      return r as Awaited<T>;
    }, (e) => { ws.log.record({ operationId, actor: ACTOR, tool, level, state: "failed", detail: e instanceof Error ? e.message : String(e) }); throw e; });
  }

  private jobView(j: Job): JobView {
    return { id: j.id, kind: j.kind, status: j.status, progress: j.progress, provider: j.provider, attempts: j.attempts, prompt: j.request.prompt, assetIds: j.assets.map((a) => a.id), error: j.error, createdAt: j.createdAt };
  }

  private agents(ws: Active): AgentView[] {
    const byActor = new Map<string, AgentView>();
    for (const e of ws.log.list({ limit: 1000 })) {
      // Only MCP clients count as agents; the desktop UI user is not one.
      if (e.actor === ACTOR || (e.state !== "requested" && e.state !== "denied")) continue;
      const a = byActor.get(e.actor) ?? { name: e.actor, lastActivity: e.ts, calls: 0, lastTool: e.tool, denied: 0 };
      if (e.state === "requested") a.calls++; else a.denied++;
      byActor.set(e.actor, a);
    }
    return [...byActor.values()];
  }

  async dashboard(): Promise<Dashboard> {
    await this.ready;
    const gatewayBuilt = this.gatewayScript() !== null;
    const health = { sqlite: true, gatewayBuilt, node: process.versions.node, electron: process.versions.electron ?? "n/a" };
    const ws = this.ws;
    if (!ws) return { project: null, root: null, agents: [], jobs: [], assets: 0, pendingApprovals: 0, tasks: { open: 0, inProgress: 0, done: 0 }, recentEvents: [], providers: [], lastQa: this.qa[0] ?? null, spendTodayUsd: 0, health };
    const assets = ws.store.list();
    const tasks = ws.tasks.list();
    return {
      project: ws.project.manifest, root: ws.project.root, agents: this.agents(ws),
      jobs: ws.engine.listJobs().map((j) => this.jobView(j)), assets: assets.length,
      pendingApprovals: assets.filter((a) => a.approval === "pending").length,
      tasks: { open: tasks.filter((t) => t.status === "open").length, inProgress: tasks.filter((t) => t.status === "in_progress" || t.status === "blocked").length, done: tasks.filter((t) => t.status === "done").length },
      recentEvents: ws.log.list({ limit: 8 }), providers: ws.engine.listProviders(), lastQa: this.qa[0] ?? null, spendTodayUsd: ws.usage.today(), health,
    };
  }

  listFiles = async (rel: string) => (await this.need()).project.listFiles(rel);
  readFile = async (rel: string) => (await this.need()).project.readFile(rel);
  listAssets = async () => (await this.need()).store.list();

  async assetThumb(id: string): Promise<string | null> {
    const ws = await this.need();
    const rec = ws.store.get(id);
    const mime = rec && ({ png: "image/png", jpg: "image/jpeg", webp: "image/webp", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav" } as Record<string, string>)[rec.format];
    if (!rec || !mime || rec.bytes > 8 * 1024 * 1024) return null;
    return `data:${mime};base64,${fs.readFileSync(ws.store.filePath(rec)).toString("base64")}`;
  }

  async setApproval(id: string, state: "approved" | "rejected" | "pending") {
    const ws = await this.need();
    return this.audit(ws, "asset.setApproval", "modify", { id, state }, () => ws.store.setApproval(id, state));
  }

  async setTags(id: string, tags: string[]) {
    const ws = await this.need();
    return this.audit(ws, "asset.setTags", "modify", { id, tags }, () => ws.store.setTags(id, tags));
  }
  /** `files` come from the native open dialog. Inbox files (from the Blender add-on) use the same path. */
  async importFiles(files: string[]) {
    const ws = await this.need();
    return this.audit(ws, "asset.import", "modify", { count: files.length }, () => {
      const out = { imported: 0, duplicates: 0, errors: [] as string[] };
      for (const f of files) {
        try { if (ws.store.importFile(fs.readFileSync(f), f).duplicate) out.duplicates++; else out.imported++; }
        catch (e) { out.errors.push(`${path.basename(f)}: ${(e as Error).message}`); }
      }
      return out;
    });
  }
  /** Files the Blender add-on placed in .openforge/inbox. Re-importing is harmless: identical files are skipped. */
  async importInbox() {
    const ws = await this.need();
    const inbox = ws.project.resolve(".openforge/inbox");
    return this.importFiles(fs.existsSync(inbox) ? fs.readdirSync(inbox).map((f) => path.join(inbox, f)) : []);
  }
  async exportAsset(id: string, destDir: string) {
    const ws = await this.need();
    return this.audit(ws, "asset.export", "modify", { id, destDir }, () => ws.store.exportTo(id, destDir));
  }
  async processAsset(id: string, operation: AssetOperation) {
    const ws = await this.need();
    return this.audit(ws, `asset.${operation}`, "modify", { id }, () => processAsset(ws.store, id, operation), (made) => made.every((a) => ws.store.verify(a)));
  }
  /** Same prompt, new seed: a variation of an existing generated asset. */
  async regenerate(id: string): Promise<JobView> {
    const ws = await this.need();
    const rec = ws.store.get(id);
    if (!rec || rec.provider === "import" || rec.derivedFrom) throw new Error("Only directly generated assets can be regenerated.");
    const seed = Math.floor(Math.random() * 2 ** 31);
    const args = { prompt: rec.prompt, seed };
    const job = rec.category === "model3d" ? ws.engine.submitModel(args) : ws.engine.submitImage({ ...args, size: Math.max(rec.width ?? 512, rec.height ?? 512) });
    return this.track(ws, "generate.variation", { assetId: id, seed }, job);
  }

  async generate(prompt: string, aspectRatio: string, size: number, count: number, providerId?: string, preset?: string): Promise<JobView> {
    const ws = await this.need();
    const args = { prompt, aspectRatio, size, count, ...(providerId ? { provider: providerId } : {}), ...(preset ? { preset } : {}) };
    return this.track(ws, "generate.image", args, ws.engine.submitImage(args));
  }

  async generateAudio(prompt: string, kind: "sfx" | "music", seconds: number | null): Promise<JobView> {
    const ws = await this.need();
    const args = { prompt, kind, ...(seconds ? { seconds } : {}) };
    return this.track(ws, "generate.audio", args, ws.engine.submitAudio(args));
  }

  async enhancePrompt(prompt: string): Promise<string> {
    const ws = await this.need();
    const first = ws.textModels.find((m) => m.id === ws.defaultText) ?? ws.textModels[0];
    if (!first) throw new Error("Add a provider with a text model in Settings first.");
    return this.audit(ws, "prompt.enhance", "read", { model: first.model }, async () => {
      const reply = await first.complete('Rewrite a game-art request as one vivid image prompt under 60 words: subject, materials, colors, lighting, mood. Keep what was asked for; add nothing unrelated. Reply with JSON only: {"prompt": "..."}', prompt);
      const better = (extractJson(reply) as { prompt?: unknown }).prompt;
      if (typeof better !== "string" || !better.trim()) throw new Error("The model did not return a prompt.");
      return better.trim().slice(0, 1000);
    });
  }

  async assetInfo(id: string) {
    const rec = (await this.need()).store.get(id);
    if (!rec) throw new Error("Unknown asset.");
    return rec;
  }

  async robloxAccount() {
    const creator = loadProviderConfig().roblox;
    const apiKey = await defaultCredentialStore().get("roblox");
    if (!creator || !apiKey) throw new Error("Set up Roblox upload in Settings (your user or group id, and an Open Cloud API key).");
    return { creator, apiKey };
  }

  /** Only reached after the confirmation dialog in main.ts. */
  async uploadToRoblox(id: string) {
    const ws = await this.need();
    const rec = await this.assetInfo(id);
    if (rec.synthetic) throw new Error("This is a mock placeholder, not something to upload.");
    if (rec.robloxAssetId) throw new Error(`Already uploaded as rbxassetid://${rec.robloxAssetId}.`);
    const { creator, apiKey } = await this.robloxAccount();
    return this.audit(ws, "roblox.upload", "modify", { id }, async () => {
      const out = await uploadToRoblox({ apiKey, creator, name: rec.prompt, description: "Made with OpenForge", data: fs.readFileSync(ws.store.filePath(rec)), format: rec.format });
      return ws.store.setRobloxAssetId(id, out.assetId);
    });
  }

  async generateModel(prompt: string, targetTriangles: number): Promise<JobView> {
    const ws = await this.need();
    const args = { prompt, targetTriangles };
    return this.track(ws, "generate.model", args, ws.engine.submitModel(args));
  }

  private track(ws: Active, tool: string, args: unknown, job: Job): JobView {
    const operationId = crypto.randomUUID();
    ws.log.record({ operationId, actor: ACTOR, tool, level: "modify", state: "requested", args });
    void ws.engine.waitFor(job.id).then((done) => {
      ws.log.record({ operationId, actor: ACTOR, tool, level: "modify", state: done.status === "succeeded" ? "executed" : "failed", detail: { jobId: done.id, status: done.status, error: done.error } });
      if (done.status === "succeeded" && done.assets.every((a) => ws.store.verify(a))) ws.log.record({ operationId, actor: ACTOR, tool, level: "modify", state: "verified" });
      if (done.status === "succeeded") this.env.notify?.("Generation finished", `${done.assets.length} asset(s) ready for review.`);
      else if (done.status === "failed") this.env.notify?.("Generation failed", (done.error ?? "Unknown error").slice(0, 140));
    });
    return this.jobView(job);
  }

  async modelMesh(id: string) {
    const ws = await this.need();
    const rec = ws.store.get(id);
    if (!rec || rec.format !== "glb") throw new Error("Not a GLB asset.");
    return extractMesh(fs.readFileSync(ws.store.filePath(rec)));
  }

  blender = async () => { const p = findBlender(); return p ? { found: true, path: p } : { found: false }; };

  async cleanupModel(id: string, targetTriangles: number | null) {
    const ws = await this.need();
    return this.audit(ws, "model.cleanup", "modify", { id, targetTriangles }, async () => {
      const parent = ws.store.get(id);
      if (!parent || parent.format !== "glb") throw new Error("Select a GLB asset.");
      const { glb, report } = await blenderCleanup(fs.readFileSync(ws.store.filePath(parent)), { targetTriangles: targetTriangles ?? undefined });
      return ws.store.addDerived(parent, { data: glb, format: "glb", model: `blender-${report.blender}`, category: "model3d", license: parent.license }, "blender-cleanup");
    }, (a) => ws.store.verify(a));
  }

  jobs = async () => (await this.need()).engine.listJobs().map((j) => this.jobView(j));
  cancelJob = async (id: string) => (await this.need()).engine.cancel(id);
  events = async (limit: number) => (await this.need()).log.list({ limit });

  /** The command agents launch. The packaged app runs it itself, so no separate Node install is needed. */
  gatewayServer(allowWrite: boolean): Server {
    const script = this.gatewayScript();
    if (!script) throw new Error("Gateway bundle not found.");
    const args = [script, "--project", "current", "--allow", allowWrite ? "read,modify" : "read"];
    return this.env.packaged ? { command: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: "1" } } : { command: "node", args };
  }
  connections = (allowWrite: boolean) => connectionStatus(this.gatewayServer(allowWrite));

  async gatewaySnippets(allow: string): Promise<GatewaySnippets> {
    const ws = await this.need();
    const script = this.gatewayScript() ?? "<path-to>/out/gateway/stdio.mjs";
    const args = [script, "--project", ws.project.root, "--allow", allow];
    const q = (s: string) => (/[\s"']/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
    // Packaged builds have no repo checkout, so the guaranteed runtime is the app's own Electron binary running as Node.
    const viaElectron = this.env.packaged;
    const command = viaElectron ? process.execPath : "node";
    const envObj = viaElectron ? { ELECTRON_RUN_AS_NODE: "1" } : undefined;
    return {
      claudeCode: `claude mcp add openforge${viaElectron ? " -e ELECTRON_RUN_AS_NODE=1" : ""} -- ${q(command)} ${args.map(q).join(" ")}`,
      codexToml: `[mcp_servers.openforge]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}\n${viaElectron ? 'env = { ELECTRON_RUN_AS_NODE = "1" }\n' : ""}`,
      genericJson: JSON.stringify({ mcpServers: { openforge: { command, args, ...(envObj ? { env: envObj } : {}) } } }, null, 2),
      httpNote: "Streamable HTTP is available (servers/gateway/dist/http.js, 127.0.0.1 only, bearer token). ChatGPT custom connectors need a public HTTPS endpoint with OAuth 2.1 per the MCP authorization spec; the local bearer-token endpoint is not sufficient and OpenForge does not expose one publicly.",
    };
  }

  /** Spawn the real gateway over stdio, connect as an MCP client and list what it exposes. */
  async probeGateway(): Promise<{ tools: ToolView[]; resources: string[] }> {
    const ws = await this.need();
    const script = this.gatewayScript();
    if (!script) throw new Error("Gateway bundle not found. Rebuild the app (pnpm --filter @openforge/desktop build).");
    const transport = new StdioClientTransport({ command: NODE, args: [script, "--project", ws.project.root], env: nodeEnv(), stderr: "ignore" });
    const client = new Client({ name: "openforge-desktop-probe", version: "0.1.0" });
    await client.connect(transport);
    try {
      const tools = (await client.listTools()).tools.map((t) => ({ name: t.name, description: t.description ?? "", readOnly: t.annotations?.readOnlyHint === true }));
      const resources = (await client.listResources()).resources.map((r) => r.uri);
      return { tools, resources };
    } finally {
      await client.close();
    }
  }

  async toolchain(): Promise<ToolchainItem[]> {
    const { defaultToolchain } = await import("@openforge/checks");
    const tc = defaultToolchain();
    const items: Array<[string, string]> = [
      ["rojo", "Filesystem sync with Roblox Studio"], ["lune", "Luau runtime + syntax checking"], ["selene", "Luau linter"],
    ];
    const found = await Promise.all(items.map(async ([name, purpose]) => {
      const loc = await tc.locate(name);
      return { name, found: !!loc, version: loc?.version, path: loc?.cwd ? `via rokit (${loc.cwd})` : undefined, purpose };
    }));
    let rokit: ToolchainItem = { name: "rokit", found: false, purpose: "Installs rojo, lune and selene (needed for Luau/Rojo checks)" };
    try { rokit = { ...rokit, found: true, version: (await exec("rokit", ["--version"], { env: toolEnv(), timeout: 8000 })).stdout.trim() }; } catch { /* not installed */ }
    const blender = findBlender();
    let blenderVersion: string | undefined;
    if (blender) { try { blenderVersion = (await exec(blender, ["--version"], { timeout: 15000 })).stdout.split("\n")[0]?.trim(); } catch { /* version is informational */ } }
    return [rokit, ...found, { name: "blender", found: !!blender, path: blender ?? undefined, version: blenderVersion, purpose: "3D cleanup and export (optional)" }];
  }

  async runProjectChecks(): Promise<CheckView[]> {
    const ws = await this.need();
    return this.audit(ws, "checks.run", "read", {}, () => runChecks(ws.project));
  }

  qaRuns = async () => this.qa;

  /** Runs the repository's real vitest suite; nothing is reported unless it actually ran. */
  async runQa(): Promise<QaRun> {
    const startedAt = new Date();
    const id = crypto.randomUUID();
    if (!this.repoRoot) {
      const run: QaRun = { id, startedAt: startedAt.toISOString(), ms: 0, passed: 0, failed: 0, total: 0, results: [], error: "The repository test suite needs a source checkout of OpenForge. Use \"Check project (Luau/Rojo)\" to run real checks on the open project." };
      this.qa.unshift(run); return run;
    }
    let out = "";
    let error: string | undefined;
    try {
      const r = await exec(NODE, [path.join(this.repoRoot, "node_modules/vitest/vitest.mjs"), "run", "--reporter=json"], { cwd: this.repoRoot, env: nodeEnv(), maxBuffer: 32e6, timeout: 300000 });
      out = r.stdout;
    } catch (e) {
      const err = e as { stdout?: string; message: string };
      out = err.stdout ?? ""; error = out ? undefined : err.message;
    }
    const results: QaRun["results"] = [];
    try {
      const json = JSON.parse(out.slice(out.indexOf("{")));
      for (const f of json.testResults ?? []) for (const t of f.assertionResults ?? []) {
        results.push({ name: t.fullName ?? t.title, file: path.relative(this.repoRoot, f.name), status: t.status, ms: Math.round(t.duration ?? 0), message: (t.failureMessages ?? []).join("\n") || undefined });
      }
    } catch { error ??= "Could not parse test output."; }
    const run: QaRun = { id, startedAt: startedAt.toISOString(), ms: Date.now() - startedAt.getTime(), passed: results.filter((r) => r.status === "passed").length, failed: results.filter((r) => r.status === "failed").length, total: results.length, results, error };
    this.qa.unshift(run);
    return run;
  }

  // ---- tasks ----
  listTasks = async () => (await this.need()).tasks.list();
  async createTask(title: string, description: string) {
    const ws = await this.need();
    return this.audit(ws, "task.create", "modify", { title }, () => ws.tasks.create({ title, description }));
  }
  async taskContext(id: string): Promise<TaskContextView> { return (await this.need()).tasks.contextFor(id); }
  async forceReleaseTask(id: string) {
    const ws = await this.need();
    return this.audit(ws, "task.forceRelease", "modify", { id }, () => ws.tasks.forceRelease(id));
  }

  async reopenTask(id: string) {
    const ws = await this.need();
    return this.audit(ws, "task.reopen", "modify", { id }, () => ws.tasks.reopen(id, ACTOR));
  }
  agentProfiles = async () => (await this.need()).tasks.agents();

  // ---- UI builder ----
  async uiDesign(screen: string, theme: string): Promise<string> {
    const sample = SAMPLES[screen as keyof typeof SAMPLES];
    if (!sample) throw new Error(`Unknown screen "${screen}".`);
    return JSON.stringify(designScreen({ ...sample, theme }), null, 2);
  }
  private parseSpec(json: string): unknown { try { return JSON.parse(json); } catch (e) { throw new Error(`Not valid JSON: ${(e as Error).message}`); } }
  async uiValidate(specJson: string): Promise<UiResult> {
    try { const spec = this.parseSpec(specJson); const v = validateSpec(spec); return { ok: true, nodeCount: v.nodeCount, warnings: lintSpec(spec) }; }
    catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  async uiGenerate(specJson: string): Promise<UiResult> {
    try { const spec = this.parseSpec(specJson); const g = generateLuau(spec); return { ok: true, nodeCount: g.nodeCount, warnings: lintSpec(spec), buildScript: g.buildScript, runtimeScript: g.runtimeScript }; }
    catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  async uiSave(name: string, specJson: string, overwrite: boolean): Promise<string[]> {
    const ws = await this.need();
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,50}$/.test(name)) throw new Error("Name must start with a letter and use letters, digits, _ or -.");
    return this.audit(ws, "ui.save", "modify", { name, overwrite }, () => {
      const spec = this.parseSpec(specJson);
      const g = generateLuau(spec);
      const rel = (ext: string) => `.openforge/ui/${name}.${ext}`;
      const target = ws.project.resolve(rel("spec.json"));
      if (fs.existsSync(target) && !overwrite) throw new Error(`${rel("spec.json")} already exists. Tick "overwrite" to replace it.`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const files: Record<string, string> = { "spec.json": JSON.stringify(validateSpec(spec).spec, null, 2) + "\n", "build.luau": g.buildScript };
      if (g.runtimeScript) files["runtime.client.luau"] = g.runtimeScript;
      const written: string[] = [];
      for (const [ext, body] of Object.entries(files)) { const t = ws.project.resolve(rel(ext)); fs.writeFileSync(`${t}.tmp`, body); fs.renameSync(`${t}.tmp`, t); written.push(rel(ext)); }
      return written;
    }, (w) => w.every((f) => fs.existsSync(ws.project.resolve(f))));
  }

  // ---- scene & animation builders ----
  private buildScript(kind: "scene" | "animation", specJson: string): { script: string; warnings: string[] } {
    const spec = this.parseSpec(specJson);
    if (kind === "scene") return generateScene(spec);
    return { script: generateAnimation(spec).script, warnings: [] };
  }
  async buildGenerate(kind: "scene" | "animation", specJson: string) {
    try { return { ok: true, ...this.buildScript(kind, specJson) }; } catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  async buildSave(kind: "scene" | "animation", name: string, specJson: string, overwrite: boolean): Promise<string[]> {
    const ws = await this.need();
    if (kind !== "scene" && kind !== "animation") throw new Error("Unknown builder.");
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,50}$/.test(name)) throw new Error("Name must start with a letter and use letters, digits, _ or -.");
    return this.audit(ws, `${kind}.save`, "modify", { name, overwrite }, () => {
      const { script } = this.buildScript(kind, specJson);
      const rel = (ext: string) => `.openforge/${kind}/${name}.${ext}`;
      const target = ws.project.resolve(rel("spec.json"));
      if (fs.existsSync(target) && !overwrite) throw new Error(`${rel("spec.json")} already exists. Tick "overwrite" to replace it.`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const written = [rel("spec.json"), rel("build.luau")];
      fs.writeFileSync(target, specJson);
      fs.writeFileSync(ws.project.resolve(rel("build.luau")), script);
      return written;
    }, (w) => w.every((f) => fs.existsSync(ws.project.resolve(f))));
  }

  // ---- visual profile ----
  getProfile = async () => (await this.need()).profile.get();
  async updateProfile(edit: unknown) { const ws = await this.need(); return this.audit(ws, "profile.update", "modify", {}, () => ws.profile.update(edit)); }
  async addReferenceBytes(data: Uint8Array, ext: string, kind: VisualReference["kind"], tags: string[], note: string) {
    const ws = await this.need();
    return this.audit(ws, "profile.addReference", "modify", { kind, tags }, () => ws.profile.addReference({ data, ext, kind, tags, note }));
  }
  async removeReference(id: string) { const ws = await this.need(); return this.audit(ws, "profile.removeReference", "modify", { id }, () => { ws.profile.removeReference(id); return ws.profile.get(); }); }
  async refThumb(id: string): Promise<string | null> {
    const ws = await this.need();
    const ref = ws.profile.get().references.find((r) => r.id === id);
    if (!ref) return null;
    const ext = path.extname(ref.file).slice(1).replace("jpg", "jpeg");
    return `data:image/${ext};base64,${fs.readFileSync(ws.project.resolve(ref.file)).toString("base64")}`;
  }

  // ---- providers ----
  private async settings(): Promise<ProviderSettings> {
    const ws = await this.need();
    const creds = defaultCredentialStore();
    const cfg = loadProviderConfig();
    const keyPresent: Record<string, boolean> = {};
    for (const id of [...cfg.connections.map((c) => c.id), "roblox"]) keyPresent[id] = !!(await creds.get(id));
    const comfyDir = path.join(os.homedir(), "ComfyUI");
    return {
      config: cfg, keyPresent, credentialStore: creds.name,
      presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, baseUrl: p.baseUrl, image: !!p.image, media: p.media, needsKey: p.needsKey, defaultTextModel: p.defaultTextModel, imageModelHint: p.imageModelHint })),
      detectedComfyDir: fs.existsSync(comfyPython(comfyDir)) && fs.existsSync(path.join(comfyDir, "main.py")) ? comfyDir : null,
      canStoreKeys: process.platform === "darwin", warnings: ws.warnings, providers: ws.engine.listProviders(), usageTodayUsd: ws.usage.today(),
    };
  }
  providerSettings = () => this.settings();
  async saveProviderSettings(config: ProviderSettings["config"]) {
    const parsed = ProviderConfigFile.parse(config);
    saveProviderConfig(parsed);
    await this.rebuild();
    return this.settings();
  }

  /** Keys are only accepted for connections that exist in the saved settings (and for Roblox upload). */
  private requireAccount(id: string): void {
    if (id === "roblox" && loadProviderConfig().roblox) return;
    this.connection(id);
  }
  private connection(id: string): Connection {
    const found = loadProviderConfig().connections.find((c) => c.id === id);
    if (!found) throw new Error(`Save the connection "${id}" first.`);
    return found;
  }
  private async account(id: string) {
    const c = this.connection(id);
    return { id, preset: c.preset, baseUrl: c.baseUrl || PRESETS[c.preset].baseUrl, apiKey: await defaultCredentialStore().get(id) };
  }

  async setApiKey(id: string, key: string) {
    this.requireAccount(id);
    const creds = defaultCredentialStore();
    if (!creds.set) throw new Error(`Set OPENFORGE_KEY_${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")} in the environment on this platform.`);
    await creds.set(id, key.trim());
    await this.rebuild();
    return this.settings();
  }
  async deleteApiKey(id: string) {
    this.requireAccount(id);
    await defaultCredentialStore().delete?.(id);
    await this.rebuild();
    return this.settings();
  }
  async testProvider(id: string) {
    const ws = await this.need();
    if (loadProviderConfig().connections.some((c) => c.id === id)) return testAccount(await this.account(id));
    const p = ws.engine.getProvider(id);
    if (!p) throw new Error(`Provider ${id} is not registered.`);
    return p.testConnection();
  }
  async listModels(id: string) { return listModels(await this.account(id)); }

  async textModels() {
    if (!this.ws) await this.ready;
    const ws = this.ws;
    if (!ws) return [];
    const first = (m: { id: string }) => Number(m.id === ws.defaultText);
    return [...ws.textModels].sort((a, b) => first(b) - first(a)).map((m) => ({ id: m.id, label: m.label, model: m.model }));
  }

  /** Ask a text model for a spec. It is validated like any hand-written one; nothing is run or saved here. */
  async draftSpec(kind: "ui" | "ui-freeform" | "scene" | "animation", description: string, connectionId: string) {
    const ws = await this.need();
    const model = ws.textModels.find((m) => m.id === connectionId);
    if (!model) throw new Error("That text model is not configured. Add one in Settings.");
    return this.audit(ws, "spec.draft", "read", { kind, connection: connectionId, model: model.model }, async () => {
      const out = await draftSpec(kind, description, (system, user) => model.complete(system, user), ws.profile.retrieve(description).brief);
      return { json: JSON.stringify(out.spec, null, 2), attempts: out.attempts, model: model.model };
    });
  }
}
