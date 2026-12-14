/**
 * Draft a UI, scene or animation spec from a description, using any text model. The model only ever
 * produces data: it must pass the same validator as a hand-written spec before anything is generated.
 */
import { validateAnimation, RIGS } from "./animation.js";
import { CLASSES } from "./props.js";
import { validateSpec } from "./schema.js";
import { MATERIALS, validateScene } from "./scene.js";

export type SpecKind = "ui" | "scene" | "animation";
export type Complete = (system: string, user: string) => Promise<string>;

const VALIDATE: Record<SpecKind, (s: unknown) => unknown> = { ui: validateSpec, scene: validateScene, animation: validateAnimation };

/** One valid spec per kind: small local models follow an example far better than a description. */
export const EXAMPLES: Record<SpecKind, unknown> = {
  ui: { schemaVersion: 1, root: { class: "ScreenGui", name: "MenuGui", props: { ResetOnSpawn: false }, children: [
    { class: "Frame", name: "Panel", props: { Size: [0.5, 0, 0.4, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], BackgroundColor3: "#202228" }, children: [
      { class: "TextButton", name: "Play", props: { Text: "Play", Size: [0.6, 0, 0, 48], Position: [0.2, 0, 0.6, 0], TextSize: 20, Font: "GothamBold" }, children: [] },
    ] },
  ] } },
  scene: { schemaVersion: 1, name: "Campsite", lighting: { clockTime: 18, brightness: 2, ambient: "#404050" }, nodes: [
    { class: "Part", name: "Ground", position: [0, 0.5, 0], size: [24, 1, 24], material: "Grass", color: "#4B7A3A" },
    { class: "Part", name: "Fire", position: [0, 2, 0], size: [2, 2, 2], material: "Neon", color: "#FF8A2A", children: [{ class: "PointLight", name: "Glow", color: "#FF8A2A", brightness: 3, range: 20 }] },
  ] },
  animation: { schemaVersion: 1, name: "Nod", rig: "R15", loop: true, priority: "Action", keyframes: [
    { time: 0, poses: { Head: { rotation: [0, 0, 0] } } },
    { time: 0.3, poses: { Head: { rotation: [20, 0, 0] } } },
    { time: 0.6, poses: { Head: { rotation: [0, 0, 0] } } },
  ] },
};

function instructions(kind: SpecKind): string {
  if (kind === "ui") {
    const classes = Object.entries(CLASSES).map(([name, d]) => `${name}: ${Object.entries(d.props).map(([p, t]) => `${p}(${typeof t === "object" ? t.values.join("|") : t})`).join(", ")}`).join("\n");
    return `Produce a Roblox UI spec: {"schemaVersion":1,"root":node}. node = {"class","name","props","children","interactions"?,"onActivated"?}. The root is a ScreenGui. Names are unique, start with a letter, and use letters, digits, _ and spaces.
Value formats: UDim2 = [xScale,xOffset,yScale,yOffset], UDim = [scale,offset], Vector2 = [x,y], Color3 = "#RRGGBB", enums = the value name, assetId = "" unless given.
Buttons may have "interactions": {"hover": props, "press": props, "tweenSeconds": 0.12} and "onActivated": [{"do":"show"|"hide"|"toggle","target":name} or {"do":"custom","name":identifier}].
Set TextSize (14 or more) and Font on every text element. Prefer scale sizing so it works on phones; tap targets at least 44px.
Classes and their allowed properties (use no others):
${classes}`;
  }
  if (kind === "scene") {
    return `Produce a Roblox scene spec: {"schemaVersion":1,"name":string,"lighting"?:{"clockTime","brightness","ambient","outdoorAmbient"},"nodes":[node]}.
node = {"class","name","position":[x,y,z],"rotation":[degrees],"size":[x,y,z],"color":"#RRGGBB","material","shape"?,"transparency"?,"anchored"?,"canCollide"?,"brightness"?,"range"?,"children"?}.
class is Part, WedgePart, SpawnLocation, Model, Folder, PointLight or SpotLight. Only parts have position, size, material (${MATERIALS.join(", ")}) and shape (Block, Ball, Cylinder; Part only). Lights are children of a part and take only color, brightness (0 to 40), range (0 to 60). Every colour is a "#RRGGBB" string. clockTime is 0 to 24. Sibling names are unique. Units are studs, Y is up, the ground is y=0. Parts should touch or rest on each other, not float.`;
  }
  return `Produce a Roblox animation spec: {"schemaVersion":1,"name":string,"rig":"R15"|"R6","loop":bool,"priority":"Action","keyframes":[{"time":seconds,"poses":{bodyPart:{"rotation":[x,y,z],"position"?:[x,y,z]}}}]}.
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
      VALIDATE[kind](spec);
      return { spec, attempts: attempt };
    } catch (e) {
      if (attempt >= 3) throw new Error(`The model could not produce a valid ${kind} spec after ${attempt} tries.\n${(e as Error).message.slice(0, 600)}`);
      user = `${user}\n\nYour previous reply was rejected:\n${(e as Error).message.slice(0, 1500)}\nReturn a corrected, complete JSON object.`;
    }
  }
}
