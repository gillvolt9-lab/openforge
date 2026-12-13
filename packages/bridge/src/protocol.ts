import { z } from "zod";
import type { PermissionLevel } from "@openforge/shared-types";

/** Property value encoding shared with the Studio plugin (Roblox types are not JSON). */
const num = z.number().finite();
export const Value = z.union([
  num, z.string().max(200_000), z.boolean(), z.null(),
  z.object({ t: z.literal("UDim2"), v: z.tuple([num, num, num, num]) }).strict(),
  z.object({ t: z.literal("UDim"), v: z.tuple([num, num]) }).strict(),
  z.object({ t: z.literal("Vector2"), v: z.tuple([num, num]) }).strict(),
  z.object({ t: z.literal("Vector3"), v: z.tuple([num, num, num]) }).strict(),
  z.object({ t: z.literal("Color3"), v: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).strict(),
  z.object({ t: z.literal("CFrame"), v: z.tuple([num, num, num]), r: z.tuple([num, num, num]).optional() }).strict(),
  z.object({ t: z.literal("Enum"), enum: z.string().regex(/^[A-Za-z]{1,40}$/), name: z.string().regex(/^[A-Za-z0-9_]{1,40}$/) }).strict(),
]);
export type Value = z.infer<typeof Value>;

/** Properties that must never be set through generic property operations. */
export const DENIED_PROPERTIES = new Set(["Parent", "ClassName", "Source", "LinkedSource", "SourceAssetId", "RobloxLocked", "Archivable"]);
const PropName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,50}$/).refine((n) => !DENIED_PROPERTIES.has(n), "this property cannot be set through the bridge");
export const Properties = z.record(PropName, Value).refine((o) => Object.keys(o).length <= 50, "too many properties");

/** Classes the bridge may create. Everything else is refused. */
export const CREATABLE = [
  "Folder", "Model", "Part", "WedgePart", "SpawnLocation", "Attachment", "ProximityPrompt", "ClickDetector", "PointLight", "SpotLight", "Sound",
  "ScreenGui", "BillboardGui", "SurfaceGui", "Frame", "ScrollingFrame", "TextLabel", "TextButton", "ImageLabel", "ImageButton",
  "UIListLayout", "UIGridLayout", "UIPadding", "UIStroke", "UICorner", "UIGradient", "UIAspectRatioConstraint", "UISizeConstraint", "UITextSizeConstraint",
  "Script", "LocalScript", "ModuleScript",
] as const;

/** Instance path: "/"-separated names starting at a service, e.g. "Workspace/Map/Door". "game" (or empty) is the DataModel. */
export const InstancePath = z.string().max(500).regex(/^(game|[^/\0]+(\/[^/\0]+)*)?$/, "path segments are separated by / and cannot be empty");

export interface OpSpec { level: PermissionLevel; summary: (a: any) => string; args: z.ZodType<any> }
const path1 = z.object({ path: InstancePath });
export const OPS = {
  "studio.info": { level: "read", args: z.object({}).strict(), summary: () => "Read Studio session info" },
  "explorer.list": { level: "read", args: z.object({ path: InstancePath.default("game"), depth: z.number().int().min(0).max(6).default(2), maxChildren: z.number().int().min(1).max(500).default(200) }).strict(), summary: (a) => `List ${a.path || "game"} (depth ${a.depth})` },
  "instance.get": { level: "read", args: z.object({ path: InstancePath, properties: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,50}$/)).max(60).optional() }).strict(), summary: (a) => `Read ${a.path}` },
  "selection.get": { level: "read", args: z.object({}).strict(), summary: () => "Read current selection" },
  "script.read": { level: "read", args: path1.strict(), summary: (a) => `Read script ${a.path}` },
  "output.recent": { level: "read", args: z.object({ limit: z.number().int().min(1).max(500).default(100) }).strict(), summary: (a) => `Read last ${a.limit} output lines` },
  "instance.create": { level: "modify", args: z.object({ parentPath: InstancePath, className: z.enum(CREATABLE), name: z.string().regex(/^[^\0/]{1,100}$/), properties: Properties.default({}) }).strict(), summary: (a) => `Create ${a.className} "${a.name}" under ${a.parentPath}` },
  "instance.setProperties": { level: "modify", args: z.object({ path: InstancePath, properties: Properties }).strict(), summary: (a) => `Set ${Object.keys(a.properties).join(", ")} on ${a.path}` },
  "instance.rename": { level: "modify", args: z.object({ path: InstancePath, newName: z.string().regex(/^[^\0/]{1,100}$/) }).strict(), summary: (a) => `Rename ${a.path} to "${a.newName}"` },
  "instance.move": { level: "modify", args: z.object({ path: InstancePath, newParentPath: InstancePath }).strict(), summary: (a) => `Move ${a.path} under ${a.newParentPath}` },
  "script.write": { level: "modify", args: z.object({ path: InstancePath, source: z.string().max(200_000), expectedHash: z.string().regex(/^[0-9a-f]{8}$/).optional() }).strict(), summary: (a) => `Write ${a.source.length} chars to script ${a.path}` },
  "instance.delete": { level: "destructive", args: path1.strict(), summary: (a) => `DELETE ${a.path} and its descendants` },
} satisfies Record<string, OpSpec>;
export type OpName = keyof typeof OPS;
export const isOp = (s: string): s is OpName => Object.hasOwn(OPS, s);

/** FNV-1a (32-bit) over bytes: the plugin and the server both compute this for script change detection. */
export function fnv1a(data: string | Uint8Array): string {
  const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  let h = 0x811c9dc5;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export class BridgeError extends Error {
  constructor(readonly code: "no_session" | "session_lost" | "timeout" | "denied" | "cancelled" | "invalid" | "plugin_error" | "not_found" | "unavailable", message: string, readonly detail?: unknown) {
    super(message);
    this.name = "BridgeError";
  }
}
