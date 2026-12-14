import type { AssetRecord, EventRecord, ProjectManifest, ProviderCapabilities, Task, VisualProfileData, VisualReference, Handoff } from "@openforge/shared-types";

export interface JobView {
  id: string; kind: "image" | "model3d" | "audio"; status: string; progress: number; provider: string; attempts: number;
  prompt: string; assetIds: string[]; error?: string; createdAt: string;
}
export interface AgentView { name: string; lastActivity: string; calls: number; lastTool: string; denied: number }
export interface ToolView { name: string; description: string; readOnly: boolean }
export interface QaResult { name: string; file: string; status: string; ms: number; message?: string }
export interface QaRun { id: string; startedAt: string; ms: number; passed: number; failed: number; total: number; results: QaResult[]; error?: string }
export interface ToolchainItem { name: string; found: boolean; path?: string; version?: string; purpose: string }
export interface FileEntryView { path: string; type: "file" | "dir"; bytes?: number }
export interface CheckView { name: string; status: "passed" | "failed" | "skipped" | "error"; durationMs: number; summary: string; tool?: string; findings: Array<{ file?: string; line?: number; severity: string; code?: string; message: string }> }
export interface UiResult { ok: boolean; error?: string; nodeCount?: number; warnings?: Array<{ node: string; message: string }>; buildScript?: string; runtimeScript?: string | null }
export interface ConnectionView { id: string; preset: string; baseUrl?: string; textModel?: string; imageModel?: string; pricePerImageUsd?: number }
export interface ProviderConfigView {
  connections: ConnectionView[];
  comfyui?: { baseUrl: string; workflowFile?: string; checkpoint?: string; installDir?: string };
  defaultImage?: string;
  defaultText?: string;
  spendLimitUsdPerDay?: number;
  roblox?: { userId?: string; groupId?: string };
}
export interface PresetView { id: string; label: string; baseUrl: string; image: boolean; media?: "model3d" | "audio"; needsKey: boolean; defaultTextModel?: string; imageModelHint?: string }
export interface TextModelView { id: string; label: string; model: string }
export interface ProviderSettings {
  config: ProviderConfigView;
  presets: PresetView[];
  keyPresent: Record<string, boolean>;
  /** A ComfyUI checkout found on this computer, offered when none is configured. */
  detectedComfyDir: string | null;
  credentialStore: string;
  canStoreKeys: boolean;
  warnings: string[];
  providers: ProviderCapabilities[];
  usageTodayUsd: number;
}
export interface TaskContextView { note: string; task: Task; handoffs: Handoff[]; projectRules: string; conflicts: Array<{ path: string; taskId: string; taskTitle: string; owner: string | null }>; timeline: Array<{ ts: string; agent: string; event: string; detail?: string }>; suggestedAgents: string[] }

export interface Dashboard {
  project: ProjectManifest | null; root: string | null;
  agents: AgentView[]; jobs: JobView[]; assets: number; pendingApprovals: number;
  tasks: { open: number; inProgress: number; done: number };
  recentEvents: EventRecord[]; providers: ProviderCapabilities[]; lastQa: QaRun | null;
  spendTodayUsd: number;
  health: { sqlite: boolean; gatewayBuilt: boolean; node: string; electron: string };
}

export interface GatewaySnippets { claudeCode: string; codexToml: string; genericJson: string; httpNote: string }

/** The only surface the renderer can call; implemented over IPC in preload.ts. */
export interface AppInfo {
  name: string; version: string; packaged: boolean; platform: string; arch: string; electron: string; node: string;
  dataDir: string; logsDir: string; gatewayScript: string | null; execPath: string;
}
export interface ClientView { id: string; label: string; available: boolean; connected: boolean; detail: string }
export interface PrefsView { theme: "system" | "dark" | "light"; activeSection: string; notifications: boolean }

export interface StudioOp { id: string; op: string; level: string; summary: string; requester: string; state: string; args: unknown; createdAt: string; error?: { code: string; message: string } }
export interface StudioStatus {
  port: number; error?: string; pairingCode: string; codeExpiresAt: string;
  sessions: Array<{ id: string; studio: { placeName?: string; placeId?: number; mode?: string }; pluginVersion: string; connectedAt: string }>;
  ops: StudioOp[]; pluginBundled: boolean; pluginInstalled: boolean; pluginPath: string;
}

export interface InvokeApi {
  dashboard(): Promise<Dashboard>;
  recentProjects(): Promise<string[]>;
  openProject(): Promise<Dashboard>;
  openProjectAt(root: string, init: boolean): Promise<Dashboard>;
  listFiles(rel: string): Promise<{ entries: FileEntryView[]; truncated: boolean }>;
  readFile(rel: string): Promise<{ content: string; bytes: number; truncated: boolean }>;
  listAssets(): Promise<AssetRecord[]>;
  assetThumb(id: string): Promise<string | null>;
  setApproval(id: string, state: "approved" | "rejected" | "pending"): Promise<AssetRecord>;
  generate(prompt: string, aspectRatio: string, size: number, count: number, providerId?: string, preset?: string): Promise<JobView>;
  /** Cut-out, sheet split or texture maps; results are new assets. */
  processAsset(id: string, operation: "cutout" | "split" | "texture"): Promise<AssetRecord[]>;
  generateAudio(prompt: string, kind: "sfx" | "music", seconds: number | null): Promise<JobView>;
  /** Rewrite a short image prompt into a detailed one with a text model. */
  enhancePrompt(prompt: string): Promise<string>;
  /** Publishes to the user's Roblox account after a native confirmation; null if they decline. */
  uploadToRoblox(id: string): Promise<AssetRecord | null>;
  connections(allowWrite: boolean): Promise<ClientView[]>;
  /** Registers the gateway with an agent after a native confirmation; null if declined. */
  connectClient(id: string, allowWrite: boolean): Promise<string | null>;
  disconnectClient(id: string): Promise<string | null>;
  textModels(): Promise<TextModelView[]>;
  listModels(connectionId: string): Promise<string[]>;
  draftSpec(kind: "ui" | "ui-freeform" | "scene" | "animation", description: string, connectionId: string): Promise<{ json: string; attempts: number; model: string }>;
  generateModel(prompt: string, targetTriangles: number): Promise<JobView>;
  modelMesh(id: string): Promise<{ positions: number[]; indices: number[]; truncated: boolean }>;
  cleanupModel(id: string, targetTriangles: number | null): Promise<AssetRecord>;
  blender(): Promise<{ found: boolean; path?: string }>;
  jobs(): Promise<JobView[]>;
  cancelJob(id: string): Promise<boolean>;
  events(limit: number): Promise<EventRecord[]>;
  gatewaySnippets(allow: string): Promise<GatewaySnippets>;
  probeGateway(): Promise<{ tools: ToolView[]; resources: string[] }>;
  toolchain(): Promise<ToolchainItem[]>;
  runQa(): Promise<QaRun>;
  qaRuns(): Promise<QaRun[]>;
  runProjectChecks(): Promise<CheckView[]>;
  listTasks(): Promise<Task[]>;
  createTask(title: string, description: string): Promise<Task>;
  taskContext(id: string): Promise<TaskContextView>;
  forceReleaseTask(id: string): Promise<Task>;
  /** A designed screen with starter content, as spec JSON. */
  uiDesign(screen: string, theme: string): Promise<string>;
  uiValidate(specJson: string): Promise<UiResult>;
  uiGenerate(specJson: string): Promise<UiResult>;
  uiSave(name: string, specJson: string, overwrite: boolean): Promise<string[]>;
  getProfile(): Promise<VisualProfileData>;
  updateProfile(edit: unknown): Promise<VisualProfileData>;
  addReference(kind: VisualReference["kind"], tags: string[], note: string): Promise<VisualReference | null>;
  removeReference(id: string): Promise<VisualProfileData>;
  refThumb(id: string): Promise<string | null>;
  providerSettings(): Promise<ProviderSettings>;
  saveProviderSettings(config: ProviderSettings["config"]): Promise<ProviderSettings>;
  setApiKey(connectionId: string, key: string): Promise<ProviderSettings>;
  deleteApiKey(connectionId: string): Promise<ProviderSettings>;
  testProvider(id: string): Promise<{ ok: boolean; message: string }>;
  appInfo(): Promise<AppInfo>;
  getPrefs(): Promise<PrefsView>;
  setPrefs(partial: Partial<PrefsView>): Promise<PrefsView>;
  installToolchain(): Promise<{ ok: boolean; message: string }>;
  revealDataDir(): Promise<void>;
  saveBlenderAddon(): Promise<string | null>;
  importInbox(): Promise<{ imported: number; duplicates: number; errors: string[] }>;
  reopenTask(id: string): Promise<Task>;
  agentProfiles(): Promise<Array<{ name: string; capabilities: string[] }>>;
  studioScriptSource(opId: string): Promise<string | null>;
  buildGenerate(kind: "scene" | "animation", specJson: string): Promise<{ ok: boolean; error?: string; script?: string; warnings?: string[] }>;
  buildSave(kind: "scene" | "animation", name: string, specJson: string, overwrite: boolean): Promise<string[]>;
  setTags(id: string, tags: string[]): Promise<AssetRecord>;
  importAssets(): Promise<{ imported: number; duplicates: number; errors: string[] }>;
  exportAsset(id: string): Promise<string | null>;
  regenerate(id: string): Promise<JobView>;
  studioStatus(): Promise<StudioStatus>;
  studioApprove(id: string): Promise<StudioStatus>;
  studioDeny(id: string): Promise<StudioStatus>;
  studioNewCode(): Promise<StudioStatus>;
  studioInstallPlugin(): Promise<{ ok: boolean; message: string }>;
}

/** Everything the renderer sees: invoke-style calls plus main→renderer events. */
export interface OpenForgeApi extends InvokeApi {
  onNavigate(cb: (section: string) => void): () => void;
}

export const API_METHODS = [
  "dashboard", "recentProjects", "openProject", "openProjectAt", "listFiles", "readFile", "listAssets", "assetThumb", "setApproval",
  "generate", "generateModel", "modelMesh", "cleanupModel", "blender", "jobs", "cancelJob", "events", "gatewaySnippets", "probeGateway",
  "toolchain", "runQa", "qaRuns", "runProjectChecks", "listTasks", "createTask", "taskContext", "forceReleaseTask",
  "uiDesign", "uiValidate", "uiGenerate", "uiSave", "getProfile", "updateProfile", "addReference", "removeReference", "refThumb",
  "providerSettings", "saveProviderSettings", "setApiKey", "deleteApiKey", "testProvider", "textModels", "listModels", "draftSpec", "processAsset", "connections", "connectClient", "disconnectClient", "generateAudio", "enhancePrompt", "uploadToRoblox",
  "appInfo", "getPrefs", "setPrefs", "installToolchain", "revealDataDir", "saveBlenderAddon", "importInbox", "reopenTask", "agentProfiles", "studioScriptSource", "buildGenerate", "buildSave", "setTags", "importAssets", "exportAsset", "regenerate",
  "studioStatus", "studioApprove", "studioDeny", "studioNewCode", "studioInstallPlugin",
] as const satisfies ReadonlyArray<keyof InvokeApi>;
