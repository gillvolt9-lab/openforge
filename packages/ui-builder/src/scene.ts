import { z } from "zod";
import { luaString } from "./codegen.js";

/** A scene is a tree of primitives, groups and lights. It becomes one Model in Workspace. */
export const PART_CLASSES = ["Part", "WedgePart", "SpawnLocation"] as const;
export const GROUP_CLASSES = ["Model", "Folder"] as const;
export const LIGHT_CLASSES = ["PointLight", "SpotLight"] as const;
export const MATERIALS = ["Plastic", "SmoothPlastic", "Wood", "WoodPlanks", "Metal", "DiamondPlate", "Concrete", "Brick", "Cobblestone", "Slate", "Marble", "Granite", "Sand", "Grass", "Glass", "Neon", "Fabric", "Ice"] as const;
export const SHAPES = ["Block", "Ball", "Cylinder"] as const;

const num = z.number().finite();
const vec = (min: number, max: number) => z.tuple([num.min(min).max(max), num.min(min).max(max), num.min(min).max(max)]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be #RRGGBB");
const name = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_ -]{0,60}$/, "letters, digits, spaces, _ and -");

export interface SceneNode {
  class: (typeof PART_CLASSES | typeof GROUP_CLASSES | typeof LIGHT_CLASSES)[number];
  name: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  size?: [number, number, number];
  color?: string;
  material?: (typeof MATERIALS)[number];
  shape?: (typeof SHAPES)[number];
  transparency?: number;
  anchored?: boolean;
  canCollide?: boolean;
  brightness?: number;
  range?: number;
  children?: SceneNode[];
}

const Node: z.ZodType<SceneNode> = z.lazy(() => z.object({
  class: z.enum([...PART_CLASSES, ...GROUP_CLASSES, ...LIGHT_CLASSES]),
  name,
  position: vec(-100_000, 100_000).optional(),
  rotation: vec(-360, 360).optional(),
  size: vec(0.05, 2048).optional(),
  color: color.optional(),
  material: z.enum(MATERIALS).optional(),
  shape: z.enum(SHAPES).optional(),
  transparency: num.min(0).max(1).optional(),
  anchored: z.boolean().optional(),
  canCollide: z.boolean().optional(),
  brightness: num.min(0).max(40).optional(),
  range: num.min(0).max(60).optional(),
  children: z.array(Node).optional(),
}).strict());

export const SceneSpec = z.object({
  schemaVersion: z.literal(1),
  name,
  lighting: z.object({ clockTime: num.min(0).max(24).optional(), brightness: num.min(0).max(10).optional(), ambient: color.optional(), outdoorAmbient: color.optional() }).strict().optional(),
  nodes: z.array(Node).max(2000),
}).strict();
export type SceneSpec = z.infer<typeof SceneSpec>;

const isPart = (c: string) => (PART_CLASSES as readonly string[]).includes(c);
const isLight = (c: string) => (LIGHT_CLASSES as readonly string[]).includes(c);

export function validateScene(input: unknown): { spec: SceneSpec; nodeCount: number; warnings: string[] } {
  const parsed = SceneSpec.safeParse(input);
  if (!parsed.success) throw new Error("Invalid scene spec:\n" + parsed.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"));
  const errors: string[] = [], warnings: string[] = [];
  let count = 0;
  const walk = (nodes: SceneNode[], parent: SceneNode | null, at: string, depth: number) => {
    const seen = new Set<string>();
    for (const n of nodes) {
      count++;
      const where = `${at}${n.name}`;
      if (seen.has(n.name)) errors.push(`${where}: duplicate sibling name`);
      seen.add(n.name);
      if (depth > 12) errors.push(`${where}: nested too deeply`);
      if (isLight(n.class)) {
        if (!parent || !isPart(parent.class)) errors.push(`${where}: a light must be a child of a part`);
        if (n.position || n.size || n.material) errors.push(`${where}: lights take color, brightness and range only`);
      }
      if (!isPart(n.class) && (n.size || n.material || n.shape)) errors.push(`${where}: only parts have size, material or shape`);
      if (isPart(n.class) && n.anchored === false) warnings.push(`${where}: unanchored parts fall when the game starts`);
      if (n.shape && n.class !== "Part") errors.push(`${where}: shape applies to Part only`);
      if (n.children?.length && isLight(n.class)) errors.push(`${where}: lights cannot have children`);
      walk(n.children ?? [], n, `${where}/`, depth + 1);
    }
  };
  walk(parsed.data.nodes, null, "", 0);
  if (count > 2000) errors.push(`${count} objects; the limit is 2000`);
  if (errors.length) throw new Error("Invalid scene spec:\n" + errors.map((e) => `- ${e}`).join("\n"));
  return { spec: parsed.data, nodeCount: count, warnings };
}

const rgb = (h: string) => `Color3.fromRGB(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
const v3 = (a: readonly number[]) => `Vector3.new(${a.map(Number).join(", ")})`;
const MARK = "OpenForgeScene";

/**
 * Luau that builds the scene as one Model. It builds detached, then swaps it in atomically, and it
 * refuses to replace anything it did not create itself (marked with an attribute).
 */
export function generateScene(input: unknown, opts: { parent?: "Workspace" | "detached"; returnRoot?: boolean } = {}): { script: string; nodeCount: number; warnings: string[] } {
  const { spec, nodeCount, warnings } = validateScene(input);
  const node = (n: SceneNode, ind: string): string => {
    const p: string[] = [];
    if (isPart(n.class)) {
      const pos = n.position ?? [0, 0, 0], rot = n.rotation ?? [0, 0, 0];
      if (n.shape) p.push(`Shape = Enum.PartType.${n.shape}`);
      p.push(`Size = ${v3(n.size ?? [4, 1, 2])}`);
      p.push(`CFrame = CFrame.new(${pos.map(Number).join(", ")}) * CFrame.Angles(${rot.map((d) => `math.rad(${Number(d)})`).join(", ")})`);
      p.push(`Anchored = ${n.anchored ?? true}`);
      if (n.canCollide !== undefined) p.push(`CanCollide = ${n.canCollide}`);
      if (n.material) p.push(`Material = Enum.Material.${n.material}`);
      if (n.transparency !== undefined) p.push(`Transparency = ${Number(n.transparency)}`);
    }
    if (n.color) p.push(`Color = ${rgb(n.color)}`);
    if (n.brightness !== undefined) p.push(`Brightness = ${Number(n.brightness)}`);
    if (n.range !== undefined) p.push(`Range = ${Number(n.range)}`);
    const kids = (n.children ?? []).map((c) => node(c, ind + "\t"));
    return `${ind}{ class = ${luaString(n.class)}, name = ${luaString(n.name)}, props = {${p.length ? ` ${p.join(", ")} ` : ""}}, children = {${kids.length ? `\n${kids.join(",\n")},\n${ind}` : ""}} }`;
  };
  const lines = [
    `-- Generated by OpenForge (${nodeCount} objects). Replaces only a ${luaString(spec.name)} model that OpenForge made earlier.`,
    `local tree = {`,
    spec.nodes.map((n) => node(n, "\t")).join(",\n"),
    `}`,
    ``,
    `local function build(data, parent)`,
    `\tlocal inst = Instance.new(data.class)`,
    `\tinst.Name = data.name`,
    `\tfor key, value in pairs(data.props) do`,
    `\t\tinst[key] = value`,
    `\tend`,
    `\tfor _, child in ipairs(data.children) do`,
    `\t\tbuild(child, inst)`,
    `\tend`,
    `\tinst.Parent = parent`,
    `\treturn inst`,
    `end`,
    ``,
    `local root = Instance.new("Model")`,
    `root.Name = ${luaString(spec.name)}`,
    `root:SetAttribute(${luaString(MARK)}, true)`,
    `for _, data in ipairs(tree) do`,
    `\tbuild(data, root)`,
    `end`,
  ];
  if ((opts.parent ?? "Workspace") === "Workspace") {
    lines.push(
      ``,
      `local workspace = game:GetService("Workspace")`,
      `local existing = workspace:FindFirstChild(root.Name)`,
      `if existing then`,
      `\tassert(existing:GetAttribute(${luaString(MARK)}), root.Name .. " already exists and was not made by OpenForge; rename the scene")`,
      `\texisting:Destroy()`,
      `end`,
      `root.Parent = workspace`,
    );
    const l = spec.lighting;
    if (l) {
      lines.push(`local lighting = game:GetService("Lighting")`);
      if (l.clockTime !== undefined) lines.push(`lighting.ClockTime = ${Number(l.clockTime)}`);
      if (l.brightness !== undefined) lines.push(`lighting.Brightness = ${Number(l.brightness)}`);
      if (l.ambient) lines.push(`lighting.Ambient = ${rgb(l.ambient)}`);
      if (l.outdoorAmbient) lines.push(`lighting.OutdoorAmbient = ${rgb(l.outdoorAmbient)}`);
    }
  }
  if (opts.returnRoot) lines.push(`return root`);
  return { script: lines.join("\n") + "\n", nodeCount, warnings };
}
