import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateAnimation, generateScene, validateAnimation, validateScene } from "@openforge/ui-builder";
import { defaultToolchain } from "@openforge/checks";
import { tmpDir } from "./helpers.js";

const scene = { schemaVersion: 1, name: "Vault", nodes: [
  { class: "Model", name: "Door", children: [
    { class: "Part", name: "Slab", position: [0, 4, 0], rotation: [0, 90, 0], size: [6, 8, 1], color: "#D4A24C", material: "Metal", children: [{ class: "PointLight", name: "Glow", range: 12, brightness: 2 }] },
    { class: "Part", name: "Wheel", shape: "Cylinder", size: [1, 3, 3], position: [0, 4, 1] },
  ] },
] };
const anim = { schemaVersion: 1, name: "Wave", rig: "R15", loop: true, keyframes: [
  { time: 0, poses: { RightUpperArm: { rotation: [0, 0, 0] } } },
  { time: 0.5, poses: { RightUpperArm: { rotation: [0, 0, 150] }, RightLowerArm: { rotation: [0, 0, 30] } } },
] };

describe("scene spec", () => {
  it("counts objects and warns about unanchored parts", () => {
    expect(validateScene(scene).nodeCount).toBe(4);
    expect(validateScene({ ...scene, nodes: [{ class: "Part", name: "a", anchored: false }] }).warnings[0]).toMatch(/fall/);
  });
  it("rejects misplaced lights, duplicate names, scripts and bad values", () => {
    const bad = (nodes: unknown[]) => () => validateScene({ ...scene, nodes });
    expect(bad([{ class: "PointLight", name: "x" }])).toThrow(/child of a part/);
    expect(bad([{ class: "Part", name: "a" }, { class: "Part", name: "a" }])).toThrow(/duplicate/);
    expect(bad([{ class: "Script", name: "s" }])).toThrow();
    expect(bad([{ class: "Part", name: "a", size: [0, 1, 1] }])).toThrow();
    expect(bad([{ class: "Model", name: "m", material: "Wood" }])).toThrow(/only parts/);
  });
  it("never replaces something it did not create", () => {
    const code = generateScene(scene).script;
    expect(code).toContain('assert(existing:GetAttribute("OpenForgeScene")');
    expect(generateScene(scene, { parent: "detached" }).script).not.toContain("game:GetService");
  });
});

describe("animation spec", () => {
  it("requires increasing times and real body parts", () => {
    expect(validateAnimation(anim).duration).toBe(0.5);
    expect(() => validateAnimation({ ...anim, keyframes: [anim.keyframes[1], anim.keyframes[0]] })).toThrow(/increase/);
    expect(() => validateAnimation({ ...anim, rig: "R6" })).toThrow(/not an R6 body part/);
  });
});

const hasLune = !!(await defaultToolchain().locate("lune"));
describe.skipIf(!hasLune)("generated scene and animation code runs (Lune, @lune/roblox instances)", () => {
  function run(script: string, probe: string): any {
    const dir = tmpDir();
    const file = path.join(dir, "run.luau");
    fs.writeFileSync(file, `local roblox = require("@lune/roblox")
local serde = require("@lune/serde")
local Instance, CFrame, Vector3, Color3, Enum = roblox.Instance, roblox.CFrame, roblox.Vector3, roblox.Color3, roblox.Enum
local root = (function()
${script}
end)()
${probe}`);
    return JSON.parse(execFileSync("lune", ["run", file], { cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8" }).trim());
  }
  it("builds the scene hierarchy with typed properties", () => {
    const out = run(generateScene(scene, { parent: "detached", returnRoot: true }).script, `
local door = root:FindFirstChild("Door")
local slab = door:FindFirstChild("Slab")
print(serde.encode("json", { marked = root:GetAttribute("OpenForgeScene"), kids = #door:GetChildren(), size = { slab.Size.X, slab.Size.Y }, y = slab.CFrame.Position.Y, material = slab.Material.Name, anchored = slab.Anchored, light = slab:FindFirstChild("Glow").Range, shape = door.Wheel.Shape.Name }))`);
    expect(out).toEqual({ marked: true, kids: 2, size: [6, 8], y: 4, material: "Metal", anchored: true, light: 12, shape: "Cylinder" });
  });
  it("builds a nested KeyframeSequence with unauthored ancestors at weight 0", () => {
    const out = run(generateAnimation(anim, { parent: "detached", returnRoot: true }).script, `
local frames = root:GetChildren()
table.sort(frames, function(a, b) return a.Time < b.Time end)
local last = frames[2]
local upper = last.HumanoidRootPart.LowerTorso.UpperTorso
print(serde.encode("json", { frames = #frames, loop = root.Loop, rootWeight = last.HumanoidRootPart.Weight, armWeight = upper.RightUpperArm.Weight, lower = upper.RightUpperArm.RightLowerArm.Name }))`);
    expect(out).toEqual({ frames: 2, loop: true, rootWeight: 0, armWeight: 1, lower: "RightLowerArm" });
  });
});
