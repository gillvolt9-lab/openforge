import { CLASSES, type PropType } from "./props.js";
import { validateSpec, type UiNode, type UiSpec } from "./schema.js";

/** Escape any string into a safe Luau double-quoted literal. */
export function luaString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (c < 32 || c === 127) out += `\\${String(c).padStart(3, "0")}`;
    else out += ch;
  }
  return out + '"';
}

const n = (v: unknown) => String(Number(v));
const hex = (h: string) => `Color3.fromRGB(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;

export function luaValue(type: PropType, v: unknown): string {
  if (typeof type === "object") return `Enum.${type.enum}.${v}`;
  switch (type) {
    case "string": case "assetId": return luaString(String(v));
    case "number": return n(v);
    case "boolean": return v ? "true" : "false";
    case "UDim2": { const a = v as number[]; return `UDim2.new(${n(a[0])}, ${n(a[1])}, ${n(a[2])}, ${n(a[3])})`; }
    case "UDim": { const a = v as number[]; return `UDim.new(${n(a[0])}, ${n(a[1])})`; }
    case "Vector2": { const a = v as number[]; return `Vector2.new(${n(a[0])}, ${n(a[1])})`; }
    case "Color3": return hex(v as string);
    case "ColorSequence": return `ColorSequence.new({${(v as { t: number; color: string }[]).map((k) => `ColorSequenceKeypoint.new(${n(k.t)}, ${hex(k.color)})`).join(", ")}})`;
  }
}

const ident = (k: string) => k; // property names come from the allow-list, so they are safe identifiers

function nodeLiteral(node: UiNode, indent: string): string {
  const def = CLASSES[node.class]!;
  const props = Object.entries(node.props ?? {}).map(([k, v]) => `${ident(k)} = ${luaValue(def.props[k]!, v)}`);
  const kids = (node.children ?? []).map((c) => nodeLiteral(c, indent + "\t"));
  const lines = [`${indent}{`, `${indent}\tclass = ${luaString(node.class)},`, `${indent}\tname = ${luaString(node.name)},`];
  lines.push(`${indent}\tprops = {${props.length ? ` ${props.join(", ")} ` : ""}},`);
  lines.push(`${indent}\tchildren = {${kids.length ? "\n" + kids.join(",\n") + `,\n${indent}\t` : ""}},`);
  lines.push(`${indent}}`);
  return lines.join("\n");
}

function collect(node: UiNode, out: UiNode[] = []): UiNode[] {
  out.push(node);
  for (const c of node.children ?? []) collect(c, out);
  return out;
}

/** Pick a Luau long-bracket level that cannot be closed by the content. */
function longString(s: string): string {
  let level = 0;
  while (s.includes(`]${"=".repeat(level)}]`)) level++;
  const eq = "=".repeat(level);
  return `[${eq}[\n${s}]${eq}]`;
}

export function runtimeScript(spec: UiSpec): string | null {
  const nodes = collect(spec.root).filter((x) => x.interactions || x.onActivated?.length);
  if (nodes.length === 0) return null;
  const blocks = nodes.map((b) => {
    const def = CLASSES[b.class]!;
    const props = new Set([...Object.keys(b.interactions?.hover ?? {}), ...Object.keys(b.interactions?.press ?? {})]);
    const table = (o: Record<string, unknown> | undefined) => `{ ${Object.entries(o ?? {}).map(([k, v]) => `${k} = ${luaValue(def.props[k]!, v)}`).join(", ")} }`;
    const l: string[] = [`do`, `\tlocal button = find(${luaString(b.name)})`];
    if (props.size) {
      l.push(`\tlocal base = { ${[...props].map((p) => `${p} = button.${p}`).join(", ")} }`);
      l.push(`\tlocal hoverProps, pressProps = ${table(b.interactions?.hover)}, ${table(b.interactions?.press)}`);
      l.push(`\tlocal info = TweenInfo.new(${n(b.interactions?.tweenSeconds ?? 0.12)}, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)`);
      l.push(`\tlocal hovering = false`);
      l.push(`\tlocal function tweenTo(goal) TweenService:Create(button, info, goal):Play() end`);
      l.push(`\tlocal function restState()\n\t\tlocal goal = table.clone(base)\n\t\tif hovering then for key, value in hoverProps do goal[key] = value end end\n\t\treturn goal\n\tend`);
      l.push(`\tbutton.MouseEnter:Connect(function() hovering = true; if next(hoverProps) then tweenTo(hoverProps) end end)`);
      l.push(`\tbutton.MouseLeave:Connect(function() hovering = false; tweenTo(base) end)`);
      l.push(`\tbutton.MouseButton1Down:Connect(function() if next(pressProps) then tweenTo(pressProps) end end)`);
      l.push(`\tbutton.MouseButton1Up:Connect(function() tweenTo(restState()) end)`);
    }
    if (b.onActivated?.length) {
      l.push(`\tbutton.Activated:Connect(function()`);
      for (const a of b.onActivated) {
        if (a.do === "custom") l.push(`\t\tactions:Fire(${luaString(a.name)}, button)`);
        else if (a.do === "toggle") l.push(`\t\tdo local t = find(${luaString(a.target)}); t.Visible = not t.Visible end`);
        else l.push(`\t\tfind(${luaString(a.target)}).Visible = ${a.do === "show" ? "true" : "false"}`);
      }
      l.push(`\tend)`);
    }
    l.push(`end`);
    return l.join("\n");
  });
  return [
    "-- Generated by OpenForge from a UI spec. Regenerating overwrites this script.",
    "-- Put game logic in your own script and listen to the 'UiActions' BindableEvent: actions.Event:Connect(function(name, button) ... end)",
    `local TweenService = game:GetService("TweenService")`,
    `local gui = script.Parent`,
    `local actions = gui:WaitForChild("UiActions")`,
    `local function find(name)`,
    `\treturn gui:FindFirstChild(name, true) or error("OpenForge UI: missing instance " .. name)`,
    `end`,
    "",
    blocks.join("\n\n"),
    "",
  ].join("\n");
}

export interface GenerateOptions {
  /** Where the ScreenGui is parented. "detached" leaves it unparented (for verification). */
  parent?: "StarterGui" | "detached";
  /** Append `return <root>` so a caller (e.g. a verifier) can inspect the result. */
  returnRoot?: boolean;
}

export interface Generated { buildScript: string; runtimeScript: string | null; nodeCount: number }

/** Validate a spec and emit the Luau that creates real instances (and the interaction LocalScript). */
export function generateLuau(input: unknown, opts: GenerateOptions = {}): Generated {
  const { spec, nodeCount } = validateSpec(input);
  const rt = runtimeScript(spec);
  const parent = (opts.parent ?? "StarterGui") === "detached" ? "nil" : `game:GetService("StarterGui")`;
  const lines = [
    `-- Generated by OpenForge from a UI spec (${nodeCount} nodes). Running it replaces any existing ${luaString(spec.root.name)} in the target.`,
    `local tree = ${nodeLiteral(spec.root, "")}`,
    ``,
    `local function build(node, parent)`,
    `\tlocal inst = Instance.new(node.class)`,
    `\tinst.Name = node.name`,
    `\tfor key, value in pairs(node.props) do`,
    `\t\tinst[key] = value`,
    `\tend`,
    `\tfor _, child in ipairs(node.children) do`,
    `\t\tbuild(child, inst)`,
    `\tend`,
    `\tinst.Parent = parent`,
    `\treturn inst`,
    `end`,
    ``,
    `-- Build detached first so a failure leaves the existing UI untouched.`,
    `local root = build(tree, nil)`,
  ];
  if (rt) {
    lines.push(
      `local actions = Instance.new("BindableEvent")`, `actions.Name = "UiActions"`, `actions.Parent = root`,
      `local logic = Instance.new("LocalScript")`, `logic.Name = "UiLogic"`,
      `logic.Source = ${longString(rt)}`, `logic.Parent = root`,
    );
  }
  const target = parent;
  lines.push(
    ``,
    `local parent = ${target}`,
    `if parent then`,
    `\tlocal existing = parent:FindFirstChild(${luaString(spec.root.name)})`,
    `\tif existing then existing:Destroy() end`,
    `\troot.Parent = parent`,
    `end`,
  );
  if (opts.returnRoot) lines.push(`return root`);
  return { buildScript: lines.join("\n") + "\n", runtimeScript: rt, nodeCount };
}
