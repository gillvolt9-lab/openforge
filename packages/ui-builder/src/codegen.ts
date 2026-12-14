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

/** One compact line per node: {class, name, props, children}. Studio caps a script at 200,000 characters. */
function nodeLiteral(node: UiNode, parent?: UiNode): string {
  const def = CLASSES[node.class]!;
  // constructors are aliased at the top of the script; text values are left exactly as written
  const short = (k: string, v: unknown) => {
    const value = luaValue(def.props[k]!, v);
    return value.startsWith('"') ? value : value.replaceAll("UDim2.new(", "U2(").replaceAll("Color3.fromRGB(", "C(").replaceAll("UDim.new(", "U(").replaceAll("Vector2.new(", "V(").replaceAll("Enum.Font.", "F.").replaceAll("Enum.ApplyStrokeMode.", "S.").replaceAll(", ", ",");
  };
  // leave out what Instance.new already sets (build() clears the default border itself)
  const props = Object.entries(node.props ?? {}).filter(([k, v]) => !(v === 0 && (k === "BorderSizePixel" || k === "Rotation" || k === "BackgroundTransparency"))
    // the default (Contextual) already outlines the border of anything that is not a text object
    && !(k === "ApplyStrokeMode" && v === "Border" && parent && !parent.class.startsWith("Text"))).map(([k, v]) => `${ident(k)}=${short(k, v)}`);
  const kids = (node.children ?? []).map((c) => nodeLiteral(c, node));
  // modifiers are never looked up by name, so they keep Roblox's default name
  const name = node.class.startsWith("UI") && node.class !== "UIScale" ? "" : node.name;
  return `{${luaString(node.class)},${luaString(name)},{${props.join(",")}}${kids.length ? `,{\n${kids.join(",\n")}}` : ""}}`;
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

const DURATION: Record<string, number> = { pop: 0.34, fade: 0.25, slide: 0.4, pulse: 0.9, float: 1.6, spin: 14, shine: 2.6, fill: 0.9, countup: 1, autohide: 0.3 };

/**
 * Effect functions for the generated LocalScript. Entrances register to replay each time the screen
 * is shown; loops start once. Every effect adds its own helper objects, so the spec stays small.
 */
const ANIMATION_RUNTIME = `local entrances = {}
local generation = 0

local function tween(object, seconds, goal, style, direction, repeats, reverses)
	local info = TweenInfo.new(seconds, style or Enum.EasingStyle.Quad, direction or Enum.EasingDirection.Out, repeats or 0, reverses or false)
	local made = TweenService:Create(object, info, goal)
	made:Play()
	return made
end

-- An entrance waits for its delay, and is dropped if the screen was closed or reopened meanwhile.
local function entrance(delay, prepare, run)
	table.insert(entrances, function(mine)
		prepare()
		task.delay(delay, function()
			if mine == generation then run() end
		end)
	end)
end

local function pop(object, delay, seconds)
	local scale = scaleOf(object)
	entrance(delay, function() scale.Scale = 0.6 end, function() tween(scale, seconds, { Scale = 1 }, Enum.EasingStyle.Back) end)
end

local function fade(object, delay, seconds)
	local rest = object.BackgroundTransparency
	entrance(delay, function() object.BackgroundTransparency = 1 end, function() tween(object, seconds, { BackgroundTransparency = rest }) end)
end

local function slide(object, delay, seconds)
	local rest = object.Position
	entrance(delay, function() object.Position = rest - UDim2.fromOffset(0, 140) end, function() tween(object, seconds, { Position = rest }, Enum.EasingStyle.Back) end)
end

local function fill(object, delay, seconds)
	local rest = object.Size
	entrance(delay, function() object.Size = UDim2.new(0, 0, rest.Y.Scale, rest.Y.Offset) end, function() tween(object, seconds, { Size = rest }, Enum.EasingStyle.Quart) end)
end

local function countup(object, delay, seconds)
	local text = object.Text
	local first, last = string.find(text, "%d[%d,]*")
	if not first then return end
	local digits = string.sub(text, first, last)
	local target = tonumber((string.gsub(digits, ",", "")))
	local commas = string.find(digits, ",") ~= nil
	local function show(value)
		local shown = tostring(value)
		if commas then
			shown = string.reverse((string.gsub(string.reverse(shown), "(%d%d%d)", "%1,")))
			shown = (string.gsub(shown, "^,", ""))
		end
		object.Text = string.sub(text, 1, first - 1) .. shown .. string.sub(text, last + 1)
	end
	local mine = 0
	entrance(delay, function() mine += 1; show(0) end, function()
		local run, began = mine, os.clock()
		task.spawn(function()
			while run == mine do
				local progress = math.min(1, (os.clock() - began) / seconds)
				show(math.floor(target * (1 - (1 - progress) ^ 3) + 0.5))
				if progress >= 1 then break end
				task.wait()
			end
		end)
	end)
end

local function autohide(object, delay, seconds)
	entrance(delay, function() object.Visible = true end, function()
		local rest = object.Position
		tween(object, seconds, { Position = rest - UDim2.fromOffset(0, 160) }, Enum.EasingStyle.Back, Enum.EasingDirection.In).Completed:Once(function()
			object.Visible = false
			object.Position = rest
		end)
	end)
end

local function pulse(object, delay, seconds)
	task.delay(delay, function()
		tween(scaleOf(object), seconds, { Scale = 1.08 }, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true)
	end)
end

local function float(object, delay, seconds)
	task.delay(delay, function()
		tween(object, seconds, { Position = object.Position - UDim2.fromOffset(0, 10) }, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true)
	end)
end

local function spin(object, delay, seconds)
	task.delay(delay, function()
		tween(object, seconds, { Rotation = object.Rotation + 360 }, Enum.EasingStyle.Linear, Enum.EasingDirection.InOut, -1)
	end)
end

-- A band of light that crosses the object every few seconds.
local function shine(object, delay, seconds)
	local band = Instance.new("Frame")
	band.Name = "Shine"
	band.BackgroundColor3 = Color3.new(1, 1, 1)
	band.BorderSizePixel = 0
	band.Size = UDim2.fromScale(1, 1)
	band.ZIndex = 20
	local corner = object:FindFirstChildOfClass("UICorner")
	if corner then corner:Clone().Parent = band end
	local light = Instance.new("UIGradient")
	light.Rotation = 20
	light.Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 1), NumberSequenceKeypoint.new(0.4, 1), NumberSequenceKeypoint.new(0.5, 0.45),
		NumberSequenceKeypoint.new(0.6, 1), NumberSequenceKeypoint.new(1, 1),
	})
	light.Offset = Vector2.new(-1, 0)
	light.Parent = band
	band.Parent = object
	task.delay(delay, function()
		while band.Parent do
			light.Offset = Vector2.new(-1, 0)
			tween(light, 0.7, { Offset = Vector2.new(1, 0) }, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut)
			task.wait(seconds)
		end
	end)
end

local function start()
	local window = gui:FindFirstChildWhichIsA("GuiObject")
	local function replay()
		generation += 1
		for _, run in entrances do run(generation) end
	end
	replay()
	gui:GetPropertyChangedSignal("Enabled"):Connect(function() if gui.Enabled then replay() end end)
	if window then window:GetPropertyChangedSignal("Visible"):Connect(function() if window.Visible then replay() end end) end
end`;

export function runtimeScript(spec: UiSpec): string | null {
  const nodes = collect(spec.root).filter((x) => x.interactions || x.onActivated?.length);
  const animated = collect(spec.root).filter((x) => x.animate?.length);
  if (nodes.length === 0 && animated.length === 0) return null;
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
    if (b.interactions?.grow) {
      l.push(`\tlocal size = scaleOf(button)`);
      l.push(`\tlocal function grow(to) TweenService:Create(size, TweenInfo.new(0.12, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = to }):Play() end`);
      l.push(`\tbutton.MouseEnter:Connect(function() grow(${n(b.interactions.grow)}) end)`);
      l.push(`\tbutton.MouseLeave:Connect(function() grow(1) end)`);
      l.push(`\tbutton.MouseButton1Down:Connect(function() grow(0.94) end)`);
      l.push(`\tbutton.MouseButton1Up:Connect(function() grow(${n(b.interactions.grow)}) end)`);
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
    `local function scaleOf(object)`,
    `\tlocal found = object:FindFirstChild("Motion")`,
    `\tif not found then found = Instance.new("UIScale"); found.Name = "Motion"; found.Parent = object end`,
    `\treturn found`,
    `end`,
    ...(animated.length ? [ANIMATION_RUNTIME] : []),
    "",
    blocks.join("\n\n"),
    ...(animated.length ? ["", ...animated.flatMap((x) => x.animate!.map((a) => `${a.type}(find(${luaString(x.name)}), ${n(a.delay ?? 0)}, ${n(a.duration ?? DURATION[a.type])})`)), "start()"] : []),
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
    `local U2, U, C, V, F, S = UDim2.new, UDim.new, Color3.fromRGB, Vector2.new, Enum.Font, Enum.ApplyStrokeMode`,
    `local tree = ${nodeLiteral(spec.root)}`,
    ``,
    `local function build(node, parent)`,
    `\tlocal inst = Instance.new(node[1])`,
    `\tif node[2] ~= "" then inst.Name = node[2] end`,
    `\tif inst:IsA("GuiObject") then inst.BorderSizePixel = 0 end`,
    `\tfor key, value in pairs(node[3]) do`,
    `\t\tinst[key] = value`,
    `\tend`,
    `\tfor _, child in ipairs(node[4] or {}) do`,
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
