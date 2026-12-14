/**
 * Draft a UI, scene or animation spec from a description, using any text model. The model only ever
 * produces data: it must pass the same validator as a hand-written spec before anything is generated.
 */
import { validateAnimation, RIGS } from "./animation.js";
import { designAnimation, MOTION_NAMES } from "./motion.js";
import { ICON_NAMES } from "./icons.js";
import { designScreen, SAMPLES, SCREENS, THEME_NAMES } from "./design.js";
import { CLASSES } from "./props.js";
import { validateSpec } from "./schema.js";
import { MATERIALS, validateScene } from "./scene.js";

export type SpecKind = "ui" | "ui-freeform" | "scene" | "animation";
export type Complete = (system: string, user: string) => Promise<string>;

/** Turns the model's JSON into the spec that is returned, throwing when it is not usable. */
const ACCEPT: Record<SpecKind, (s: unknown) => unknown> = {
  ui: (s) => { const spec = designScreen(s); validateSpec(spec); return spec; },
  "ui-freeform": (s) => { validateSpec(s); return s; },
  scene: (s) => { validateScene(s); return s; },
  // a library motion by name, or the model's own key poses; both are smoothed
  animation: (s) => {
    if (s && typeof s === "object" && "motion" in s) return designAnimation(s);
    validateAnimation(s);
    return { ...(s as object), smooth: true };
  },
};

/** One valid spec per kind: small local models follow an example far better than a description. */
export const EXAMPLES: Record<SpecKind, unknown> = {
  // Content only: OpenForge does the layout and styling.
  ui: { ...SAMPLES.shop, items: SAMPLES.shop.items!.slice(0, 3).map(({ name, price, icon, rarity, detail }) => ({ name, price, icon, rarity, detail })) },
  "ui-freeform": { schemaVersion: 1, root: { class: "ScreenGui", name: "MenuGui", props: { ResetOnSpawn: false }, children: [
    { class: "Frame", name: "Panel", props: { Size: [0.5, 0, 0.4, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], BackgroundColor3: "#202228" }, children: [
      { class: "TextButton", name: "Play", props: { Text: "Play", Size: [0.6, 0, 0, 48], Position: [0.2, 0, 0.6, 0], TextSize: 20, Font: "GothamBold" }, children: [] },
    ] },
  ] } },
  scene: { schemaVersion: 1, name: "Campsite", lighting: { clockTime: 18, brightness: 2, ambient: "#404050" }, nodes: [
    { class: "Part", name: "Ground", position: [0, 0.5, 0], size: [24, 1, 24], material: "Grass", color: "#4B7A3A" },
    { class: "Part", name: "Fire", position: [0, 2, 0], size: [2, 2, 2], material: "Neon", color: "#FF8A2A", children: [{ class: "PointLight", name: "Glow", color: "#FF8A2A", brightness: 3, range: 20 }] },
  ] },
  animation: { motion: "wave", speed: 1.2, intensity: 1 },
};

function instructions(kind: SpecKind): string {
  if (kind === "ui") {
    return `You write the content of a game screen; the layout and styling are done for you. Reply with:
{"screen","title","subtitle"?,"theme","accent"?,"currency"?,"items":[...],"buttons":[...]}
screen: one of ${SCREENS.join(", ")}. theme: one of ${THEME_NAMES.join(", ")}; pick the one that suits the game. accent: optional "#RRGGBB".
"style" (optional) changes the design, so use it to fit the request: {"look": "chunky"|"clean", "header": "ribbon"|"bar"|"plain", "corners": "sharp"|"round"|"pill", "layout": "grid"|"list"|"feature", "colors": {"panel","card","text","outline"}}.
item icons may be an emoji or one of ${ICON_NAMES.join(", ")} (drawn art; prefer these).
item: {"name","detail"?,"price"?,"value"?,"icon" (one common emoji),"rarity"? (common, rare, epic, legendary),"progress"? (0 to 1),"badge"? (short ribbon such as NEW or -50%)}. button: {"label","style"? (primary, secondary, danger)}.
Every screen except menu, dialog and hud needs items. battlepass: tiers in order, progress 1 claimed, 0.5 ready, 0 locked, plus top-level "progress". quests: progress per quest, value is the reward. levels: value is stars earned (0 to 3), progress 0 means locked. reveal: one item, the prize. toast: a short notification that slides in and leaves (title, subtitle, one item). menu and dialog need buttons. hud uses items (stat bars) and buttons. In settings, value "on" or "off" makes a toggle. In rewards, progress 1 means already claimed.
Write specific, playful names and short details that fit the request. Use at most 24 items.`;
  }
  if (kind === "ui-freeform") {
    const classes = Object.entries(CLASSES).map(([name, d]) => `${name}: ${Object.entries(d.props).map(([p, t]) => `${p}(${typeof t === "object" ? t.values.join("|") : t})`).join(", ")}`).join("\n");
    return `Produce a Roblox UI spec: {"schemaVersion":1,"root":node}. node = {"class","name","props","children","interactions"?,"onActivated"?}. The root is a ScreenGui. Names are unique, start with a letter, and use letters, digits, _ and spaces.
Value formats: UDim2 = [xScale,xOffset,yScale,yOffset], UDim = [scale,offset], Vector2 = [x,y], Color3 = "#RRGGBB", enums = the value name, assetId = "" unless given.
Buttons may have "interactions": {"hover": props, "press": props, "tweenSeconds": 0.12} and "onActivated": [{"do":"show"|"hide"|"toggle","target":name} or {"do":"custom","name":identifier}].
Add "animate": [{"type": "pop"|"fade"|"slide"|"pulse"|"float"|"spin"|"shine"|"fill"|"countup", "delay"?: seconds}] to elements that should move when the screen opens (cascade cards by delay), and "grow": 1.04 in button interactions.
Set TextSize (14 or more) and Font on every text element. Prefer scale sizing so it works on phones; tap targets at least 44px.
Classes and their allowed properties (use no others):
${classes}

Make it look finished: rounded UICorner everywhere, UIGradient on surfaces (a gradient also tints text on the same object, so set BackgroundColor3 to white there and put the words in a child TextLabel), UIStroke borders, consistent 8px spacing with UIPadding and UIListLayout, a dim full-screen backdrop behind windows, a clear title, hover and press states on buttons.`;
  }
  if (kind === "scene") {
    return `Produce a Roblox scene spec: {"schemaVersion":1,"name":string,"lighting"?:{"clockTime","brightness","ambient","outdoorAmbient"},"nodes":[node]}.
node = {"class","name","position":[x,y,z],"rotation":[degrees],"size":[x,y,z],"color":"#RRGGBB","material","shape"?,"transparency"?,"anchored"?,"canCollide"?,"brightness"?,"range"?,"children"?}.
class is Part, WedgePart, SpawnLocation, Model, Folder, PointLight or SpotLight. Only parts have position, size, material (${MATERIALS.join(", ")}) and shape (Block, Ball, Cylinder; Part only). Lights are children of a part and take only color, brightness (0 to 40), range (0 to 60). Every colour is a "#RRGGBB" string. clockTime is 0 to 24. Sibling names are unique. Units are studs, Y is up, the ground is y=0. Parts should touch or rest on each other, not float.`;
  }
  return `If the request is (close to) one of these motions, reply only {"motion": one of ${MOTION_NAMES.join(", ")}, "speed"?: 0.25 to 3, "intensity"?: 0.3 to 1.6, "loop"?: boolean, "with"?: a second motion for the upper body, "mirror"?: boolean, "name"?: string}. These are hand-authored with anticipation and follow-through, so prefer them.
Otherwise produce a Roblox animation spec: {"schemaVersion":1,"name":string,"rig":"R15"|"R6","loop":bool,"priority":"Action","keyframes":[{"time":seconds,"poses":{bodyPart:{"rotation":[x,y,z],"position"?:[x,y,z]}}}]}.
Times strictly increase. Rotations are degrees relative to the rest pose. R15 body parts: ${Object.keys(RIGS.R15).join(", ")}. R6 body parts: ${Object.keys(RIGS.R6).join(", ")}. Pose the same joints in the first keyframe as in later ones.`;
}

/** The outermost JSON object in a reply that may be wrapped in prose, code fences or reasoning. */
export function extractJson(reply: string): unknown {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  return JSON.parse(text.slice(start, end + 1));
}

/** Ask, validate, and give the model one chance to fix its own mistakes. */
export async function draftSpec(kind: SpecKind, request: string, complete: Complete, style = ""): Promise<{ spec: unknown; attempts: number }> {
  const system = `${instructions(kind)}\n\nExample of a valid reply (copy the structure, not the content):\n${JSON.stringify(EXAMPLES[kind])}\n\nReply with the JSON object only: no prose, no code fences.`;
  let user = style ? `${request}\n\nProject style: ${style}` : request;
  for (let attempt = 1; ; attempt++) {
    const reply = await complete(system, user);
    try {
      const spec = extractJson(reply);
      return { spec: ACCEPT[kind](spec), attempts: attempt };
    } catch (e) {
      if (attempt >= 3) throw new Error(`The model could not produce a valid ${kind} spec after ${attempt} tries.\n${(e as Error).message.slice(0, 600)}`);
      user = `${user}\n\nYour previous reply was rejected:\n${(e as Error).message.slice(0, 1500)}\nReturn a corrected, complete JSON object.`;
    }
  }
}
