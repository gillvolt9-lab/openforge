import { z } from "zod";

/** Permission tiers, ordered from least to most dangerous. */
export const PERMISSION_LEVELS = ["read", "modify", "destructive", "deployment"] as const;
export const PermissionLevel = z.enum(PERMISSION_LEVELS);
export type PermissionLevel = z.infer<typeof PermissionLevel>;

/** Lifecycle of an operation. "verified" is only recorded when a real check ran. */
export const OperationState = z.enum(["requested", "approved", "denied", "executed", "failed", "verified"]);
export type OperationState = z.infer<typeof OperationState>;

export const ProjectManifest = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1),
  platform: z.literal("roblox"),
  createdAt: z.string(),
});
export type ProjectManifest = z.infer<typeof ProjectManifest>;

export const ASSET_CATEGORIES = ["image", "gui", "model3d", "texture", "character", "audio", "animation"] as const;
export const AssetCategory = z.enum(ASSET_CATEGORIES);
export type AssetCategory = z.infer<typeof AssetCategory>;

export const ApprovalState = z.enum(["pending", "approved", "rejected"]);
export type ApprovalState = z.infer<typeof ApprovalState>;

export const AssetRecord = z.object({
  /** Set after an upload to Roblox. */
  robloxAssetId: z.string().regex(/^\d{1,20}$/).optional(),
  id: z.string(),
  projectId: z.string(),
  category: AssetCategory,
  /** Path relative to the project root. */
  file: z.string(),
  format: z.string(),
  sha256: z.string(),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  provider: z.string(),
  model: z.string(),
  /** True when the output is synthetic placeholder data, never real AI output. */
  synthetic: z.boolean(),
  prompt: z.string(),
  version: z.number().int().positive(),
  license: z.object({ name: z.string(), notes: z.string().optional() }),
  approval: ApprovalState,
  tags: z.array(z.string().min(1).max(40)).max(30).default([]),
  /** Asset this one was derived from (e.g. a Blender cleanup of a generated model). */
  derivedFrom: z.string().optional(),
  /** Geometry facts measured from the file itself (3D assets). */
  geometry: z.object({
    meshes: z.number().int(), vertices: z.number().int(), triangles: z.number().int(),
    sizeMeters: z.tuple([z.number(), z.number(), z.number()]).nullable(),
    materials: z.number().int(), textures: z.number().int(),
    issues: z.array(z.object({ severity: z.enum(["error", "warning"]), message: z.string() })),
  }).optional(),
  /** Visual profile version applied to the prompt, if any. */
  profileVersion: z.number().int().positive().optional(),
  /** The prompt actually sent to the provider after profile augmentation. */
  promptSent: z.string().optional(),
  createdAt: z.string(),
});
export type AssetRecord = z.infer<typeof AssetRecord>;

export const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;

/** Wording that reliably lifts game art; appended to the prompt for the chosen kind of asset. */
export const IMAGE_PRESETS = {
  none: { label: "As written", prompt: "", negative: "" },
  quality: { label: "Best quality", prompt: "best quality, highly detailed, sharp focus, rich color, clean composition", negative: "" },
  icon: { label: "Game icon", prompt: "game item icon, single object, whole object visible, centered with margin around it, bold readable silhouette, clean outlines, vibrant colors, soft studio lighting, glossy stylized 3d render, plain solid background, sharp focus, highly detailed", negative: "cropped, cut off, out of frame, multiple objects, busy background, photo, frame, border" },
  character: { label: "Character", prompt: "stylized game character concept art, full body, centered, clean shapes, rich color, rim lighting, plain background, sharp focus, highly detailed", negative: "extra limbs, extra fingers, deformed hands, bad anatomy, cropped head" },
  environment: { label: "Environment", prompt: "stylized game environment concept art, wide shot, strong composition, layered depth, volumetric light, vibrant color grading, highly detailed", negative: "people, user interface, frame" },
  texture: { label: "Texture", prompt: "game material texture, flat top-down view, fills the whole frame, even lighting, stylized hand painted, crisp detail", negative: "single object, perspective, cast shadow, vignette, border" },
  badge: { label: "Badge (512 circle)", prompt: "game achievement badge emblem, centered symbol inside a circular medal, bold rim, glossy stylized render, vibrant colors, fills the frame", negative: "square frame, multiple badges" },
  gamepass: { label: "Game pass (512 circle)", prompt: "game pass artwork, one bold centered hero object, radial burst background, high contrast, saturated colors, glossy stylized render, fills the frame", negative: "multiple objects, small subject" },
  pixel: { label: "Pixel item", prompt: "pixel art game item sprite, single object, centered, crisp hard edges, limited palette, plain solid background", negative: "gradient background, anti-aliasing, 3d render, photo" },
  thumbnail: { label: "Thumbnail", prompt: "game thumbnail key art, dynamic composition, dramatic lighting, saturated colors, cinematic, sharp focus, highly detailed", negative: "logo, frame" },
} as const;
export type ImagePreset = keyof typeof IMAGE_PRESETS;
export const IMAGE_PRESET_NEGATIVE = "text, letters, watermark, signature, blurry, lowres, jpeg artifacts, worst quality";

export const ImageGenerationRequest = z.object({
  prompt: z.string().min(1).max(4000),
  negativePrompt: z.string().max(4000).optional(),
  aspectRatio: z.enum(ASPECT_RATIOS).default("1:1"),
  /** Longest edge in pixels. */
  size: z.number().int().min(16).max(4096).default(512),
  count: z.number().int().min(1).max(6).default(1),
  /** Provider id; omit to use the default. */
  provider: z.string().optional(),
  model: z.string().optional(),
  seed: z.number().int().optional(),
  /** Kind of asset; adds quality wording to the prompt. */
  preset: z.enum(Object.keys(IMAGE_PRESETS) as [ImagePreset, ...ImagePreset[]]).default("none"),
  /** Augment the prompt with this project's visual profile (default true; no-op if the profile is empty). */
  useVisualProfile: z.boolean().default(true),
});
export type ImageGenerationRequest = z.infer<typeof ImageGenerationRequest>;

export const Model3DRequest = z.object({
  prompt: z.string().min(1).max(4000),
  /** Desired triangle budget; providers treat it as a hint. */
  targetTriangles: z.number().int().min(12).max(200000).default(5000),
  count: z.number().int().min(1).max(4).default(1),
  provider: z.string().optional(),
  model: z.string().optional(),
  seed: z.number().int().optional(),
  useVisualProfile: z.boolean().default(true),
});
export type Model3DRequest = z.infer<typeof Model3DRequest>;

export const AudioRequest = z.object({
  prompt: z.string().min(1).max(2000),
  kind: z.enum(["sfx", "music"]).default("sfx"),
  /** Length; omit to let the service choose. Sound effects cap at 30 s, Roblox audio at 7 minutes. */
  seconds: z.number().min(0.5).max(420).optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
});
export type AudioRequest = z.infer<typeof AudioRequest>;

export const JobStatus = z.enum(["queued", "running", "succeeded", "failed", "cancelled"]);
export type JobStatus = z.infer<typeof JobStatus>;

export const ProviderCapabilities = z.object({
  id: z.string(),
  displayName: z.string(),
  /** Synthetic providers must never be presented as real AI generation. */
  synthetic: z.boolean(),
  assetCategories: z.array(AssetCategory),
  models: z.array(z.string()),
  supportsCancel: z.boolean(),
  requiresCredentials: z.boolean(),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilities>;

export const EventRecord = z.object({
  id: z.number().int(),
  ts: z.string(),
  operationId: z.string(),
  actor: z.string(),
  tool: z.string(),
  level: PermissionLevel,
  state: OperationState,
  args: z.unknown().optional(),
  detail: z.unknown().optional(),
});
export type EventRecord = z.infer<typeof EventRecord>;

export const TaskStatus = z.enum(["open", "in_progress", "blocked", "done"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const Task = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  status: TaskStatus,
  /** Agent name currently owning the task, or null when unowned. */
  owner: z.string().nullable(),
  /** Project-relative paths this task has claimed (used for conflict detection). */
  claimedFiles: z.array(z.string()),
  /** Capabilities the task needs, matched against registered agents. */
  requires: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Task = z.infer<typeof Task>;

export const HandoffInput = z.object({
  summary: z.string().min(1).max(4000),
  decisions: z.array(z.string().max(1000)).max(50).default([]),
  filesChanged: z.array(z.string().max(500)).max(500).default([]),
  /** Results of checks the previous agent actually ran. Free text; never claim unrun checks. */
  validation: z.array(z.string().max(1000)).max(50).default([]),
  outstanding: z.array(z.string().max(1000)).max(50).default([]),
  toAgent: z.string().max(100).optional(),
});
export type HandoffInput = z.infer<typeof HandoffInput>;

export const Handoff = HandoffInput.extend({
  id: z.string(),
  taskId: z.string(),
  fromAgent: z.string(),
  createdAt: z.string(),
});
export type Handoff = z.infer<typeof Handoff>;

export const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/, "expected #RRGGBB");

export const VisualReference = z.object({
  id: z.string(),
  /** Path relative to the project root. */
  file: z.string(),
  kind: z.enum(["style", "character", "building", "ui", "material", "icon", "other"]),
  tags: z.array(z.string().min(1).max(40)).max(30),
  note: z.string().max(500).default(""),
  sha256: z.string(),
  addedAt: z.string(),
});
export type VisualReference = z.infer<typeof VisualReference>;

export const VisualProfileData = z.object({
  schemaVersion: z.literal(1),
  version: z.number().int().positive(),
  updatedAt: z.string(),
  summary: z.string().max(1000).default(""),
  palette: z.array(z.object({ name: z.string(), hex: HEX, role: z.string().default("") })).max(32).default([]),
  typography: z.object({ headings: z.string().default(""), body: z.string().default(""), notes: z.string().default("") }).default({ headings: "", body: "", notes: "" }),
  uiRules: z.array(z.string().max(300)).max(50).default([]),
  buildingStyles: z.array(z.string().max(300)).max(50).default([]),
  materialConventions: z.array(z.string().max(300)).max(50).default([]),
  namingConventions: z.array(z.string().max(300)).max(50).default([]),
  negativeConstraints: z.array(z.string().max(300)).max(50).default([]),
  references: z.array(VisualReference).default([]),
});
export type VisualProfileData = z.infer<typeof VisualProfileData>;
export const VisualProfileEdit = VisualProfileData.omit({ schemaVersion: true, version: true, updatedAt: true, references: true }).partial();
export type VisualProfileEdit = z.infer<typeof VisualProfileEdit>;

export const AgentProfile = z.object({
  name: z.string(),
  capabilities: z.array(z.string().min(1).max(40)).max(30),
  registeredAt: z.string(),
});
export type AgentProfile = z.infer<typeof AgentProfile>;
export interface TaskEvent { ts: string; agent: string; event: string; detail?: string }
