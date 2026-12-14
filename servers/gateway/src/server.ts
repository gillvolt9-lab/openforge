import crypto from "node:crypto";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ImageGenerationRequest, Model3DRequest, type PermissionLevel, AudioRequest } from "@openforge/shared-types";
import fs from "node:fs";
import path from "node:path";
import { HandoffInput, VisualProfileEdit } from "@openforge/shared-types";
import { runChecks } from "@openforge/checks";
import { BridgeClient, BridgeError, OPS, type OpRecord } from "@openforge/bridge";
import { openforgeHome } from "@openforge/providers";
import { blenderCleanup, findBlender, inspectGlb } from "@openforge/model-tools";
import { generateAnimation, generateLuau, generateScene, lintSpec, validateSpec, designScreen, resolveStyle, ICON_NAMES, SCREENS, THEME_NAMES, designAnimation, MOTION_NAMES } from "@openforge/ui-builder";
import { PathError, TaskError, type EventLog, type PermissionPolicy, type Project, type TaskStore, type UsageLedger, type VisualProfile } from "@openforge/core";
import { AssetStore, type GenerationEngine, processAsset, ASSET_OPERATIONS } from "@openforge/generation-engine";

export interface GatewayDeps {
  project: Project;
  policy: PermissionPolicy;
  log: EventLog;
  engine: GenerationEngine;
  store: AssetStore;
  tasks: TaskStore;
  profile: VisualProfile;
  usage: UsageLedger;
  /** Identifies the connected agent in the audit log. */
  actor?: string;
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (data: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (code: string, message: string): ToolResult => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: { code, message } }, null, 2) }],
});

export function createGateway(deps: GatewayDeps): McpServer {
  const { project, policy, log, engine, store, tasks, profile, usage } = deps;
  const server = new McpServer({ name: "openforge", version: "0.1.0" });
  /** The connected agent's self-reported name (from MCP initialize); informational, not authenticated. */
  const currentActor = () => server.server.getClientVersion()?.name ?? deps.actor ?? "mcp-client";

  /**
   * Every tool runs through this wrapper: permission check -> audit
   * (requested/denied/executed/failed/verified) -> structured error.
   * `verify` is an optional independent check; "verified" is only logged if it passes.
   */
  async function guarded<A, R>(
    tool: string, level: PermissionLevel, args: A,
    run: (operationId: string) => Promise<R> | R,
    verify?: (r: R) => boolean,
    /** The human approval for this call happens downstream (OpenForge Desktop); the grant is still required here. */
    delegated = false,
  ): Promise<ToolResult> {
    const operationId = crypto.randomUUID();
    const actor = currentActor();
    log.record({ operationId, actor, tool, level, state: "requested", args });
    const d = policy.decide(level, { approved: delegated });
    if (!d.allowed) {
      log.record({ operationId, actor, tool, level, state: "denied", detail: d.reason });
      return fail(d.needsApproval ? "approval_required" : "permission_denied", d.reason);
    }
    if (!delegated) log.record({ operationId, actor, tool, level, state: "approved" });
    try {
      const result = await run(operationId);
      if (delegated) {
        // OpenForge Desktop writes approved/executed/verified under this same operationId; writing them here too would duplicate.
        const rec = result as OpRecord;
        return rec.state === "failed" || rec.state === "denied" ? { ...ok(rec), isError: true } : ok(rec);
      }
      log.record({ operationId, actor, tool, level, state: "executed" });
      if (verify) {
        const passed = verify(result);
        log.record({ operationId, actor, tool, level, state: passed ? "verified" : "failed", detail: passed ? undefined : "verification failed" });
        if (!passed) return fail("verification_failed", "The operation ran but its result could not be verified.");
      }
      return ok(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.record({ operationId, actor, tool, level, state: "failed", detail: message });
      return fail(err instanceof PathError ? "path_denied" : err instanceof TaskError || err instanceof BridgeError ? err.code : "tool_error", message);
    }
  }

  server.registerTool("openforge_project_info", {
    title: "Project info",
    description: "Return the approved OpenForge project's manifest and the permission levels granted to this connection.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => guarded("openforge_project_info", "read", {}, () => ({
    manifest: project.manifest,
    grantedPermissions: [...policy.grants],
  })));

  server.registerTool("openforge_list_files", {
    title: "List project files",
    description: "List files and folders under a project-relative directory. Secrets and VCS internals are hidden.",
    inputSchema: { path: z.string().default("."), maxEntries: z.number().int().min(1).max(2000).default(500) },
    annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_list_files", "read", a, () => project.listFiles(a.path, { maxEntries: a.maxEntries })));

  server.registerTool("openforge_read_file", {
    title: "Read project file",
    description: "Read a UTF-8 text file by project-relative path. Binary files, secrets and paths outside the project are refused.",
    inputSchema: { path: z.string().min(1), maxBytes: z.number().int().min(1).max(1_000_000).default(256 * 1024) },
    annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_read_file", "read", a, () => project.readFile(a.path, { maxBytes: a.maxBytes })));

  server.registerTool("openforge_list_assets", {
    title: "List library assets",
    description: "List assets in this project's asset library, newest first, including provider, licence and approval state.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => guarded("openforge_list_assets", "read", {}, () => store.list()));

  server.registerTool("openforge_import_asset", {
    title: "Import a file into the asset library",
    description: "Import an image, 3D model or audio file that is already inside the project into the asset library (pending approval). Identical files are not duplicated.",
    inputSchema: { path: z.string().min(1), tags: z.array(z.string().max(40)).max(30).default([]), licence: z.string().max(100).optional() },
  }, (a) => guarded("openforge_import_asset", "modify", a, () => {
    const file = project.resolve(a.path);
    return store.importFile(fs.readFileSync(file), file, { tags: a.tags, licence: a.licence });
  }, (r) => store.verify(r.asset)));

  server.registerTool("openforge_tag_asset", {
    title: "Set asset tags", description: "Replace the tags of a library asset.",
    inputSchema: { assetId: z.string().uuid(), tags: z.array(z.string().max(40)).max(30) },
  }, (a) => guarded("openforge_tag_asset", "modify", a, () => store.setTags(a.assetId, a.tags)));

  server.registerTool("openforge_list_providers", {
    title: "List generation providers",
    description: "List registered AI generation providers and their capabilities. Providers marked synthetic do not run real AI.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => guarded("openforge_list_providers", "read", {}, () => engine.listProviders()));

  server.registerTool("openforge_usage", {
    title: "Provider usage",
    description: "Estimated provider spend recorded for this project: today's total (UTC) and totals per provider. Estimates exist only where a provider has cost data.",
    inputSchema: {}, annotations: { readOnlyHint: true },
  }, () => guarded("openforge_usage", "read", {}, () => ({ todayUsd: usage.today(), byProvider: usage.byProvider() })));

  server.registerTool("openforge_generate_image", {
    title: "Generate image asset",
    description:
      "Submit an image generation job through the provider abstraction and wait for it. Requires the 'modify' permission because it writes into .openforge/assets. " +
      "Output is saved as a pending-approval asset. Check `synthetic` in the result: true means a mock placeholder, not real AI output.",
    inputSchema: ImageGenerationRequest.shape,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, (a) => guarded("openforge_generate_image", "modify", a, async () => {
    const job = engine.submitImage(a);
    const done = await engine.waitFor(job.id);
    if (done.status !== "succeeded") throw new Error(`Generation ${done.status}: ${done.error ?? "no detail"}`);
    return { jobId: done.id, provider: done.provider, attempts: done.attempts, usage: done.usage, assets: done.assets };
  }, (r) => r.assets.length > 0 && r.assets.every((x) => store.verify(x))));


  server.registerTool("openforge_generate_audio", {
    title: "Generate sound effect or music",
    description: "Submit an audio job through the configured provider and wait for it. Requires 'modify'. Output is a pending-approval MP3 asset.",
    inputSchema: AudioRequest.shape,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, (a) => guarded("openforge_generate_audio", "modify", a, async () => {
    const done = await engine.waitFor(engine.submitAudio(a).id);
    if (done.status !== "succeeded") throw new Error(`Generation ${done.status}: ${done.error ?? "no detail"}`);
    return { jobId: done.id, provider: done.provider, assets: done.assets };
  }, (r) => r.assets.length > 0 && r.assets.every((x) => store.verify(x))));

  server.registerTool("openforge_process_image", {
    title: "Process an image asset",
    description: "Local pixel operations on a PNG in the library; results are new assets. cutout: transparent background (needs one object on a plain background). split: separate a sprite sheet into sprites. texture: tiling colour map plus normal (OpenGL) and roughness maps estimated from brightness.",
    inputSchema: { id: z.string(), operation: z.enum(ASSET_OPERATIONS) },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, (a) => guarded("openforge_process_image", "modify", a, () => ({ assets: processAsset(store, a.id, a.operation) }), (r) => r.assets.every((x) => store.verify(x))));

  server.registerTool("openforge_generate_model", {
    title: "Generate 3D model asset",
    description: "Submit a 3D generation job through the provider abstraction and wait for it. Requires 'modify'. Output is a GLB saved as a pending-approval asset with measured geometry (triangles, size in metres, materials, issues). `synthetic: true` means a mock placeholder box, not an AI model of your prompt. Generated models are not production-ready: inspect and clean them up first.",
    inputSchema: Model3DRequest.shape,
  }, (a) => guarded("openforge_generate_model", "modify", a, async () => {
    const done = await engine.waitFor(engine.submitModel(a).id);
    if (done.status !== "succeeded") throw new Error(`Generation ${done.status}: ${done.error ?? "no detail"}`);
    return { jobId: done.id, provider: done.provider, attempts: done.attempts, assets: done.assets };
  }, (r) => r.assets.length > 0 && r.assets.every((x) => store.verify(x))));

  server.registerTool("openforge_inspect_model", {
    title: "Inspect GLB model",
    description: "Inspect a .glb by asset id or project-relative path: triangles, vertices, size in metres (after node transforms), materials, textures, attributes and optimisation issues. Facts are measured from the file, not assumed.",
    inputSchema: { assetId: z.string().uuid().optional(), path: z.string().optional(), triangleBudget: z.number().int().min(1).max(5_000_000).default(20000) },
    annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_inspect_model", "read", a, () => {
    if (!a.assetId === !a.path) throw new Error("Provide exactly one of assetId or path.");
    const file = a.assetId ? (() => { const r = store.get(a.assetId!); if (!r) throw new Error("Unknown asset"); return store.filePath(r); })() : project.resolve(a.path!);
    return inspectGlb(fs.readFileSync(file), { triangleBudget: a.triangleBudget });
  }));

  server.registerTool("openforge_cleanup_model", {
    title: "Clean up model with Blender",
    description: "Run Blender headless on a library model asset: merge duplicate vertices, recalculate normals, optionally decimate to targetTriangles. Saves the result as a NEW asset (version+1, derivedFrom the original) in pending-approval state; the original is untouched. Requires Blender installed.",
    inputSchema: { assetId: z.string().uuid(), targetTriangles: z.number().int().min(12).max(1_000_000).optional() },
  }, (a) => guarded("openforge_cleanup_model", "modify", a, async () => {
    const parent = store.get(a.assetId);
    if (!parent || parent.format !== "glb") throw new Error("assetId must reference a .glb asset.");
    if (!findBlender()) throw new Error("Blender is not installed (set OPENFORGE_BLENDER to its executable).");
    const { glb, report } = await blenderCleanup(fs.readFileSync(store.filePath(parent)), { targetTriangles: a.targetTriangles });
    const asset = store.addDerived(parent, { data: glb, format: "glb", model: `blender-${report.blender}`, category: "model3d", license: parent.license }, "blender-cleanup");
    return { asset, report };
  }, (r) => store.verify(r.asset)));

  server.registerTool("openforge_cancel_generation", {
    title: "Cancel generation job",
    description: "Cancel a queued or running generation job by id.",
    inputSchema: { jobId: z.string().uuid() },
  }, (a) => guarded("openforge_cancel_generation", "modify", a, () => ({ cancelled: engine.cancel(a.jobId) })));

  server.registerTool("openforge_job_status", {
    title: "Generation job status",
    description: "Get status, progress and results of a generation job.",
    inputSchema: { jobId: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_job_status", "read", a, () => engine.getJob(a.jobId) ?? { error: "unknown job" }));


  server.registerTool("openforge_visual_context", {
    title: "Visual context for a request",
    description: "Retrieve this project's visual identity for an asset request: a style brief (palette, typography, UI rules, materials), negative constraints and the most relevant reference images (ids, paths, tags). Project-scoped; never returns another project's references.",
    inputSchema: { request: z.string().min(1).max(1000), limit: z.number().int().min(1).max(10).default(4) }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_visual_context", "read", a, () => profile.retrieve(a.request, { limit: a.limit })));

  server.registerTool("openforge_visual_profile_update", {
    title: "Update visual profile",
    description: "Edit the project's visual profile (summary, palette, typography, UI rules, building styles, material and naming conventions, negative constraints). Each edit bumps the version and snapshots the previous one.",
    inputSchema: VisualProfileEdit.shape,
  }, (a) => guarded("openforge_visual_profile_update", "modify", a, () => profile.update(a), (r) => r.version >= 1));


  server.registerTool("openforge_run_checks", {
    title: "Run Luau/Rojo checks",
    description: "Run real checks on the project: Luau syntax (Lune compiler), Selene lint, Rojo build. Each result is passed/failed/skipped/error; a check is only 'passed' if its tool actually ran and succeeded ('skipped' means the tool was missing or there was nothing to check). Never executes project code.",
    inputSchema: { checks: z.array(z.enum(["luau-syntax", "selene", "rojo-build"])).optional(), path: z.string().default(".") },
    annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_run_checks", "read", a, () => runChecks(project, { checks: a.checks, path: a.path })));

  const SpecArg = z.unknown().describe("UI spec: { schemaVersion: 1, root: ScreenGui node }");
  server.registerTool("openforge_ui_design", {
    title: "Design a game screen",
    description: `Build a styled, animated Roblox UI spec. You decide the content AND the design; do not accept the same look every time: choose a theme, style and layout that fit this game, and change them between screens or when asked.
brief: {screen: ${SCREENS.join("|")}, title, subtitle?, currency?, progress?, seed?,
 theme?: ${THEME_NAMES.join("|")} (omit: varies with the title), accent?: "#RRGGBB",
 style?: {look?: chunky|clean, header?: ribbon|bar|plain, corners?: sharp|round|pill, layout?: grid|list|feature (shop, inventory, rewards), motion?: lively|calm|none,
   colors?: {panel, card, text, muted, outline, backdrop}, titleFont?, bodyFont?},
 items?: [{name, detail?, price?, value?, rarity?: common|rare|epic|legendary, progress?: 0..1, badge?,
   icon?: emoji | rbxassetid://N | ${ICON_NAMES.join("|")},
   art?: [{x, y, w, h (percent, centred), color, round?: 0..0.5, rotate?, ring?: px, text?}] up to 16 shapes to draw your own icon}],
 buttons?: [{label, style?: primary|secondary|danger}],
 overrides?: [{name, props?, remove?}] to change any generated element exactly}.
Returns the spec and the style that was used. Pass the spec to openforge_ui_generate or openforge_ui_save.`,
    inputSchema: { brief: z.unknown().describe("Screen content and design choices") }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_ui_design", "read", a, () => ({ spec: designScreen(a.brief), used: resolveStyle(a.brief) })));

  server.registerTool("openforge_animation_design", {
    title: "Design a high-quality R15 animation",
    description: `Get an authored motion with anticipation, weight and follow-through instead of writing keyframes: {motion: ${MOTION_NAMES.join("|")}, speed?: 0.25..3, intensity?: 0.3..1.6, loop?, with?: second motion for the upper body (walk while waving), mirror?: swap left/right, name?}. Pass the returned spec to openforge_animation_generate.`,
    inputSchema: { brief: z.unknown().describe("Motion choice") }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_animation_design", "read", a, () => ({ spec: designAnimation(a.brief) })));

  server.registerTool("openforge_ui_validate", {
    title: "Validate UI spec",
    description: "Validate a structured Roblox UI spec and return design warnings (mobile touch targets, scaling, legibility). Supported classes: ScreenGui, Frame, ScrollingFrame, TextLabel, TextButton, ImageLabel, ImageButton, UIListLayout, UIGridLayout, UIPadding, UIStroke, UICorner, UIGradient, UIAspectRatioConstraint, UISizeConstraint, UITextSizeConstraint. Values: UDim2 [xs,xo,ys,yo], UDim [s,o], Vector2 [x,y], Color3 '#RRGGBB'.",
    inputSchema: { spec: SpecArg }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_ui_validate", "read", a, () => ({ valid: true, nodeCount: validateSpec(a.spec).nodeCount, warnings: lintSpec(a.spec) })));

  server.registerTool("openforge_ui_generate", {
    title: "Generate Luau for a UI spec",
    description: "Turn a validated UI spec into Luau that creates real instances. Returns `buildScript` (run it in Roblox Studio, e.g. with the official Roblox Studio MCP execute_luau in Edit mode; it replaces any existing ScreenGui of that name and parents atomically) and `runtimeScript` (hover/press tweens and show/hide/toggle/custom actions; embedded in the build script as a LocalScript). This tool does not touch Studio.",
    inputSchema: { spec: SpecArg }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_ui_generate", "read", a, () => ({ ...generateLuau(a.spec), warnings: lintSpec(a.spec) })));

  server.registerTool("openforge_ui_save", {
    title: "Save UI spec and generated Luau",
    description: "Save a UI spec and its generated scripts under .openforge/ui/<name>.* in the project. Refuses to replace an existing spec unless overwrite is true.",
    inputSchema: { name: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,50}$/), spec: SpecArg, overwrite: z.boolean().default(false) },
  }, (a) => guarded("openforge_ui_save", "modify", { name: a.name, overwrite: a.overwrite }, () => {
    const g = generateLuau(a.spec);
    const rel = (ext: string) => `.openforge/ui/${a.name}.${ext}`;
    const abs = project.resolve(rel("spec.json"));
    if (fs.existsSync(abs) && !a.overwrite) throw new Error(`${rel("spec.json")} already exists; pass overwrite: true to replace it.`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const files: Record<string, string> = { "spec.json": JSON.stringify(validateSpec(a.spec).spec, null, 2) + "\n", "build.luau": g.buildScript };
    if (g.runtimeScript) files["runtime.client.luau"] = g.runtimeScript;
    const written: string[] = [];
    for (const [ext, body] of Object.entries(files)) {
      const target = project.resolve(rel(ext));
      fs.writeFileSync(`${target}.tmp`, body);
      fs.renameSync(`${target}.tmp`, target);
      written.push(rel(ext));
    }
    return { written, nodeCount: g.nodeCount };
  }, (r) => r.written.every((w) => fs.existsSync(project.resolve(w)))));


  server.registerTool("openforge_scene_generate", {
    title: "Generate Luau for a scene",
    description: "Turn a scene spec into Luau that builds one Model in Workspace (run in Studio, e.g. via execute_luau). Spec: {schemaVersion:1, name, lighting?:{clockTime,brightness,ambient,outdoorAmbient}, nodes:[{class: Part|WedgePart|SpawnLocation|Model|Folder|PointLight|SpotLight, name, position?:[x,y,z], rotation?:[deg x,y,z], size?:[x,y,z], color?:'#RRGGBB', material?, shape?: Block|Ball|Cylinder, transparency?, anchored?, canCollide?, brightness?, range?, children?}]}. Lights must be children of parts. Does not touch Studio.",
    inputSchema: { spec: z.unknown() }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_scene_generate", "read", a, () => generateScene(a.spec)));

  server.registerTool("openforge_animation_generate", {
    title: "Generate Luau for an animation",
    description: "Turn an animation spec into Luau that creates a KeyframeSequence in ServerStorage/OpenForgeAnimations (the user publishes it from Studio's Animation Editor). Spec: {schemaVersion:1, name, rig: R15|R6, loop?, priority?, keyframes:[{time, poses:{BodyPartName:{position?:[x,y,z], rotation?:[deg]}}}]} with strictly increasing times.",
    inputSchema: { spec: z.unknown() }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_animation_generate", "read", a, () => generateAnimation(a.spec)));

  // ---------- Roblox Studio (through the OpenForge Desktop bridge) ----------
  const bridge = new BridgeClient(openforgeHome());
  const opList = (level: PermissionLevel) => Object.entries(OPS).filter(([, o]) => o.level === level).map(([n]) => n);
  const studioArgs = { args: z.record(z.string(), z.unknown()).default({}), sessionId: z.string().uuid().optional() };
  const paths = "Instance paths are '/'-separated from a service, e.g. 'Workspace/Map/Door'.";

  server.registerTool("openforge_studio_sessions", {
    title: "Studio sessions", description: "List Roblox Studio sessions connected to OpenForge Desktop through the OpenForge plugin.",
    inputSchema: {}, annotations: { readOnlyHint: true },
  }, () => guarded("openforge_studio_sessions", "read", {}, () => bridge.sessions()));

  server.registerTool("openforge_studio_read", {
    title: "Read from Roblox Studio",
    description: `Read the live Studio session. ${paths} ops: explorer.list {path, depth}, instance.get {path, properties?}, selection.get {}, script.read {path} (returns source + hash), output.recent {limit}, studio.info {}.`,
    inputSchema: { op: z.enum(opList("read") as [string, ...string[]]), ...studioArgs }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_studio_read", "read", a, () => bridge.request(a.op, a.args, { requester: currentActor(), sessionId: a.sessionId })));

  server.registerTool("openforge_studio_change", {
    title: "Propose a change in Roblox Studio",
    description: `Propose a change. It runs ONLY after the user approves it in OpenForge Desktop, then is verified by reading it back. If the result state is "requested", it is still waiting: poll openforge_studio_status. ${paths} ops: instance.create {parentPath, className, name, properties?}, instance.setProperties {path, properties}, instance.rename {path, newName}, instance.move {path, newParentPath}, script.write {path, source, expectedHash?} (pass the hash from script.read so concurrent edits are not overwritten). Property values: number, string, boolean, or {t:"UDim2",v:[xs,xo,ys,yo]}, {t:"Vector3",v:[x,y,z]}, {t:"Color3",v:"#RRGGBB"}, {t:"Enum",enum:"Material",name:"Wood"}, {t:"CFrame",v:[x,y,z],r:[rx,ry,rz]}.`,
    inputSchema: { op: z.enum(opList("modify") as [string, ...string[]]), ...studioArgs },
  }, (a) => guarded("openforge_studio_change", "modify", { op: a.op, sessionId: a.sessionId }, (operationId) => bridge.request(a.op, a.args, { requester: currentActor(), sessionId: a.sessionId, waitMs: 25_000, projectId: project.manifest.id, operationId }), undefined, true));

  server.registerTool("openforge_studio_delete", {
    title: "Propose deleting an instance",
    description: `Propose deleting an instance and its descendants. Requires the "destructive" grant AND the user's approval in OpenForge Desktop. ${paths}`,
    inputSchema: { path: z.string(), sessionId: z.string().uuid().optional() }, annotations: { destructiveHint: true },
  }, (a) => guarded("openforge_studio_delete", "destructive", a, (operationId) => bridge.request("instance.delete", { path: a.path }, { requester: currentActor(), sessionId: a.sessionId, waitMs: 25_000, projectId: project.manifest.id, operationId }), undefined, true));

  server.registerTool("openforge_studio_status", {
    title: "Status of a Studio operation", description: "Get the state (requested, approved, executing, verified, denied, failed, cancelled) of a Studio operation, optionally waiting up to waitSeconds.",
    inputSchema: { requestId: z.string().uuid(), waitSeconds: z.number().int().min(0).max(50).default(0) }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_studio_status", "read", a, () => bridge.status(a.requestId, a.waitSeconds * 1000)));

  const TaskId = z.string().uuid();

  server.registerTool("openforge_task_list", {
    title: "List tasks", description: "List project tasks with owner, status and claimed files. Optionally filter by status.",
    inputSchema: { status: z.enum(["open", "in_progress", "blocked", "done"]).optional() }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_task_list", "read", a, () => tasks.list({ status: a.status })));

  server.registerTool("openforge_task_context", {
    title: "Task context package",
    description: "Get the structured context to continue a task: task record, previous handoffs (summary, decisions, files changed, validation, outstanding issues), project rules and file conflicts. Shared project state only; previous agents' private reasoning is not available.",
    inputSchema: { taskId: TaskId }, annotations: { readOnlyHint: true },
  }, (a) => guarded("openforge_task_context", "read", a, () => tasks.contextFor(a.taskId)));

  server.registerTool("openforge_task_create", {
    title: "Create task", description: "Create an unowned task.",
    inputSchema: { title: z.string().min(1).max(200), description: z.string().max(4000).default(""), requires: z.array(z.string().max(40)).max(20).default([]) },
  }, (a) => guarded("openforge_task_create", "modify", a, () => tasks.create(a, currentActor())));

  server.registerTool("openforge_agent_register", {
    title: "Declare your capabilities", description: "Register this agent's capabilities (e.g. luau, ui, 3d, review) so tasks can suggest suitable agents. Self-declared, not verified.",
    inputSchema: { capabilities: z.array(z.string().min(1).max(40)).max(30) },
  }, (a) => guarded("openforge_agent_register", "modify", a, () => tasks.registerAgent(currentActor(), a.capabilities)));

  server.registerTool("openforge_agent_list", {
    title: "Registered agents", description: "List agents that declared capabilities for this project.", inputSchema: {}, annotations: { readOnlyHint: true },
  }, () => guarded("openforge_agent_list", "read", {}, () => tasks.agents()));

  server.registerTool("openforge_task_reopen", {
    title: "Retry a task", description: "Put a done or blocked task back to open so it can be claimed again.",
    inputSchema: { taskId: TaskId, reason: z.string().max(1000).default("") },
  }, (a) => guarded("openforge_task_reopen", "modify", a, () => tasks.reopen(a.taskId, currentActor(), a.reason)));

  server.registerTool("openforge_task_claim", {
    title: "Claim task",
    description: "Take ownership of a task and optionally claim project-relative files. Fails if another agent owns the task or another active task already claims one of the files (conflict detection).",
    inputSchema: { taskId: TaskId, files: z.array(z.string().max(500)).max(200).default([]) },
  }, (a) => guarded("openforge_task_claim", "modify", a, () => tasks.claim(a.taskId, currentActor(), a.files)));

  server.registerTool("openforge_task_update", {
    title: "Update task status", description: "Change the status of a task you own.",
    inputSchema: { taskId: TaskId, status: z.enum(["open", "in_progress", "blocked", "done"]) },
  }, (a) => guarded("openforge_task_update", "modify", a, () => tasks.setStatus(a.taskId, currentActor(), a.status)));

  server.registerTool("openforge_task_release", {
    title: "Release task", description: "Give up ownership and file claims of a task you own without a handoff.",
    inputSchema: { taskId: TaskId },
  }, (a) => guarded("openforge_task_release", "modify", a, () => tasks.release(a.taskId, currentActor())));

  server.registerTool("openforge_task_handoff", {
    title: "Hand off task",
    description: "Record a structured handoff (summary, decisions, files changed, validation you actually ran, outstanding issues) and release the task so another agent can claim it. Only the owner can hand off.",
    inputSchema: { taskId: TaskId, ...HandoffInput.shape },
  }, (a) => guarded("openforge_task_handoff", "modify", a, () => {
    const { taskId, ...body } = a;
    return tasks.handoff(taskId, currentActor(), body);
  }));

  server.registerResource("visual-profile", "openforge://project/visual-profile", {
    title: "Visual profile", description: "The project's persistent visual identity.", mimeType: "application/json",
  }, (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(profile.get(), null, 2) }] }));

  server.registerResource("project-manifest", "openforge://project/manifest", {
    title: "Project manifest", description: "The approved project's manifest.", mimeType: "application/json",
  }, (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(project.manifest, null, 2) }] }));

  server.registerResource("project-rules", "openforge://project/rules", {
    title: "Project rules", description: "Coding conventions and quality rules (.openforge/rules.md).", mimeType: "text/markdown",
  }, (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: project.readFile(".openforge/rules.md").content }] }));

  server.registerResource("asset", new ResourceTemplate("openforge://assets/{id}", {
    list: () => ({ resources: store.list().map((a) => ({ uri: `openforge://assets/${a.id}`, name: `${a.category} ${a.id.slice(0, 8)}`, mimeType: "application/json" })) }),
  }), { title: "Asset record", description: "Metadata for a library asset.", mimeType: "application/json" },
  (uri, vars) => {
    const rec = store.get(String(vars.id));
    if (!rec) throw new Error("Unknown asset");
    return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(rec, null, 2) }] };
  });

  return server;
}
