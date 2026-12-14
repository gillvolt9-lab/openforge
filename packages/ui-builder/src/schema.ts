import { z } from "zod";
import { CLASSES, TWEENABLE, type PropType } from "./props.js";

export const MAX_NODES = 2000;
export const MAX_DEPTH = 12;

export const ANIMATIONS = ["pop", "fade", "slide", "pulse", "float", "spin", "shine", "fill", "countup", "autohide"] as const;
export interface UiAnimation { type: (typeof ANIMATIONS)[number]; delay?: number; duration?: number }

export interface UiNode {
  class: string;
  name: string;
  props?: Record<string, unknown>;
  children?: UiNode[];
  /** Tween applied while hovering / pressing a button. */
  interactions?: { hover?: Record<string, unknown>; press?: Record<string, unknown>; tweenSeconds?: number; grow?: number };
  /** Motion played by the generated script whenever the screen appears. */
  animate?: UiAnimation[];
  onActivated?: Array<{ do: "show" | "hide" | "toggle"; target: string } | { do: "custom"; name: string }>;
}

const Action = z.union([
  z.object({ do: z.enum(["show", "hide", "toggle"]), target: z.string().min(1) }).strict(),
  z.object({ do: z.literal("custom"), name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/, "handler names are Luau identifiers") }).strict(),
]);

const Node: z.ZodType<UiNode> = z.lazy(() =>
  z.object({
    class: z.string(),
    name: z.string().regex(/^[A-Za-z][A-Za-z0-9_ ]{0,50}$/, "names start with a letter; letters, digits, _ and spaces only"),
    props: z.record(z.string(), z.unknown()).optional(),
    children: z.array(Node).optional(),
    interactions: z.object({ hover: z.record(z.string(), z.unknown()).optional(), press: z.record(z.string(), z.unknown()).optional(), tweenSeconds: z.number().min(0.02).max(2).optional(), grow: z.number().min(1).max(1.3).optional() }).strict().optional(),
    animate: z.array(z.object({ type: z.enum(ANIMATIONS), delay: z.number().min(0).max(30).optional(), duration: z.number().min(0.05).max(30).optional() }).strict()).max(5).optional(),
    onActivated: z.array(Action).max(10).optional(),
  }).strict(),
);

export const UiSpec = z.object({ schemaVersion: z.literal(1), root: Node }).strict();
export type UiSpec = z.infer<typeof UiSpec>;

const num = z.number().finite();
function checkValue(type: PropType, v: unknown): string | null {
  if (typeof type === "object") return typeof v === "string" && type.values.includes(v) ? null : `must be one of ${type.values.join(", ")}`;
  switch (type) {
    case "string": return typeof v === "string" && v.length <= 2000 ? null : "must be a string (max 2000 chars)";
    case "number": return num.safeParse(v).success ? null : "must be a finite number";
    case "boolean": return typeof v === "boolean" ? null : "must be a boolean";
    case "UDim2": return Array.isArray(v) && v.length === 4 && v.every((x) => num.safeParse(x).success) ? null : "must be [xScale, xOffset, yScale, yOffset]";
    case "UDim": return Array.isArray(v) && v.length === 2 && v.every((x) => num.safeParse(x).success) ? null : "must be [scale, offset]";
    case "Vector2": return Array.isArray(v) && v.length === 2 && v.every((x) => num.safeParse(x).success) ? null : "must be [x, y]";
    case "Color3": return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? null : "must be #RRGGBB";
    case "assetId": return v === "" || (typeof v === "string" && /^rbxassetid:\/\/\d{1,20}$/.test(v)) ? null : 'must be "" or "rbxassetid://<number>"';
    case "ColorSequence":
      return Array.isArray(v) && v.length >= 2 && v.length <= 20 && v.every((k) => k && typeof k === "object" && num.safeParse((k as { t: unknown }).t).success && (k as { t: number }).t >= 0 && (k as { t: number }).t <= 1 && /^#[0-9a-fA-F]{6}$/.test(String((k as { color: unknown }).color)))
        && (v as { t: number }[])[0]!.t === 0 && (v as { t: number }[])[v.length - 1]!.t === 1 ? null : "must be [{t, color}] from t=0 to t=1";
  }
}

export interface Validated { spec: UiSpec; nodeCount: number }

/** Parse and deeply validate a spec. Throws an Error listing every problem found. */
export function validateSpec(input: unknown): Validated {
  const parsed = UiSpec.safeParse(input);
  if (!parsed.success) throw new Error("Invalid UI spec:\n" + parsed.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"));
  const spec = parsed.data;
  const errors: string[] = [];
  const names = new Set<string>();
  const all: UiNode[] = [];
  const walk = (n: UiNode, parent: UiNode | null, depth: string, level: number) => {
    all.push(n);
    const at = `${depth}${n.name}`;
    const def = CLASSES[n.class];
    if (!def) { errors.push(`${at}: class "${n.class}" is not supported`); return; }
    if (level > MAX_DEPTH) errors.push(`${at}: nesting deeper than ${MAX_DEPTH}`);
    if (names.has(n.name)) errors.push(`${at}: duplicate name "${n.name}" (names must be unique in a spec)`);
    names.add(n.name);
    if (!parent && n.class !== "ScreenGui") errors.push(`${at}: the root must be a ScreenGui`);
    if (parent && n.class === "ScreenGui") errors.push(`${at}: ScreenGui can only be the root`);
    if (parent && !CLASSES[parent.class]?.container) errors.push(`${at}: ${parent.class} cannot have children`);
    if (parent?.class === "ScreenGui" && !def.gui) errors.push(`${at}: only GuiObjects can sit directly in a ScreenGui`);
    for (const [k, v] of Object.entries(n.props ?? {})) {
      const t = def.props[k];
      if (!t) { errors.push(`${at}: ${n.class} has no supported property "${k}"`); continue; }
      const bad = checkValue(t, v);
      if (bad) errors.push(`${at}.${k}: ${bad}`);
    }
    for (const a of n.animate ?? []) {
      if (!def.gui) errors.push(`${at}.animate: only GuiObjects can be animated`);
      if (a.type === "countup" && !["TextLabel", "TextButton"].includes(n.class)) errors.push(`${at}.animate: countup needs a text element`);
    }
    if ((n.interactions || n.onActivated) && !def.button) errors.push(`${at}: interactions/onActivated need a TextButton or ImageButton`);
    for (const which of ["hover", "press"] as const) {
      for (const [k, v] of Object.entries(n.interactions?.[which] ?? {})) {
        const t = def.props[k];
        if (!t || !(TWEENABLE as readonly string[]).includes(k)) { errors.push(`${at}.interactions.${which}.${k}: not a tweenable property`); continue; }
        const bad = checkValue(t, v);
        if (bad) errors.push(`${at}.interactions.${which}.${k}: ${bad}`);
      }
    }
    for (const c of n.children ?? []) walk(c, n, `${at}/`, level + 1);
  };
  walk(spec.root, null, "", 0);
  for (const n of all) {
    for (const a of n.onActivated ?? []) if (a.do !== "custom" && !names.has(a.target)) errors.push(`${n.name}.onActivated: unknown target "${a.target}"`);
  }
  if (all.length > MAX_NODES) errors.push(`spec has ${all.length} nodes; the limit is ${MAX_NODES}`);
  if (errors.length) throw new Error("Invalid UI spec:\n" + errors.map((e) => `- ${e}`).join("\n"));
  return { spec, nodeCount: all.length };
}
