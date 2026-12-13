import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { generateLuau, lintSpec, luaString, validateSpec } from "@openforge/ui-builder";

const example = JSON.parse(fs.readFileSync(new URL("../examples/shop-ui.spec.json", import.meta.url), "utf8"));
const clone = () => structuredClone(example);

describe("UI spec validation", () => {
  it("accepts the example spec", () => expect(validateSpec(example).nodeCount).toBe(11));
  it("rejects unknown classes and properties", () => {
    const s = clone(); s.root.children[1].children.push({ class: "Script", name: "Evil" });
    expect(() => validateSpec(s)).toThrow(/class "Script" is not supported/);
    const p = clone(); p.root.children[1].props.Source = "x";
    expect(() => validateSpec(p)).toThrow(/no supported property "Source"/);
  });
  it("type-checks values", () => {
    const s = clone(); s.root.children[0].props.Size = [1, 2]; s.root.children[0].props.TextColor3 = "gold"; s.root.children[0].props.Font = "Comic";
    expect(() => validateSpec(s)).toThrow(/Size: must be \[xScale[\s\S]*TextColor3: must be #RRGGBB[\s\S]*Font: must be one of/);
  });
  it("requires ScreenGui root, unique names and valid targets", () => {
    const a = clone(); a.root.class = "Frame";
    expect(() => validateSpec(a)).toThrow(/root must be a ScreenGui/);
    const b = clone(); b.root.children[1].name = "OpenShop";
    expect(() => validateSpec(b)).toThrow(/duplicate name/);
    const c = clone(); c.root.children[0].onActivated[0].target = "Nope";
    expect(() => validateSpec(c)).toThrow(/unknown target "Nope"/);
  });
  it("rejects interactions on non-buttons and extra keys", () => {
    const a = clone(); a.root.children[1].onActivated = [{ do: "show", target: "ShopPanel" }];
    expect(() => validateSpec(a)).toThrow(/need a TextButton or ImageButton/);
    const b = clone(); b.bogus = 1;
    expect(() => validateSpec(b)).toThrow();
  });
  it("rejects bad asset ids and ScreenGui below the root", () => {
    const a = clone(); a.root.children.push({ class: "ImageLabel", name: "Pic", props: { Image: "http://evil/x.png" } });
    expect(() => validateSpec(a)).toThrow(/rbxassetid/);
    const b = clone(); b.root.children[1].children.push({ class: "ScreenGui", name: "Inner" });
    expect(() => validateSpec(b)).toThrow(/only be the root/);
  });
});

describe("Luau generation", () => {
  it("emits real constructors, enums and atomic parenting", () => {
    const g = generateLuau(example);
    expect(g.buildScript).toContain('class = "ScreenGui"');
    expect(g.buildScript).toContain("UDim2.new(0, 120, 0, 48)");
    expect(g.buildScript).toContain("Color3.fromRGB(227, 184, 102)");
    expect(g.buildScript).toContain("Font = Enum.Font.GothamBold");
    expect(g.buildScript).toContain('game:GetService("StarterGui")');
    expect(g.buildScript.indexOf("local root = build(tree, nil)")).toBeLessThan(g.buildScript.indexOf("root.Parent = parent"));
    expect(g.runtimeScript).toContain('actions:Fire("shopOpened", button)');
    expect(g.runtimeScript).toContain("TweenService:Create");
    expect(g.buildScript).toContain('Instance.new("LocalScript")');
  });
  it("detached mode never touches StarterGui", () => {
    const g = generateLuau(example, { parent: "detached", returnRoot: true });
    expect(g.buildScript).toContain("local parent = nil");
    expect(g.buildScript.trimEnd().endsWith("return root")).toBe(true);
  });
  it("neutralises hostile text so it cannot break out of string literals", () => {
    const s = clone(); s.root.children[0].props.Text = 'x"]]) game:Destroy() --\n\0';
    const code = generateLuau(s).buildScript;
    expect(code).toContain('Text = "x\\"]]) game:Destroy() --\\n\\000"');
    expect(code).not.toMatch(/^game:Destroy/m);
  });
  it("embeds the runtime script safely even if it contains long-bracket terminators", () => {
    const s = clone(); s.root.children[0].onActivated.push({ do: "custom", name: "ok" });
    s.root.children[0].props.Text = "]]";
    expect(() => generateLuau(s)).not.toThrow();
  });
  it("luaString escapes control characters", () => expect(luaString('a\\b"\n\u0001')).toBe('"a\\\\b\\"\\n\\001"'));
  it("refuses to generate from an invalid spec", () => expect(() => generateLuau({ schemaVersion: 1 })).toThrow(/Invalid UI spec/));
});

describe("UI lint", () => {
  it("warns about mobile and scaling issues but not about the example's good parts", () => {
    const s = clone();
    s.root.children.push({ class: "TextButton", name: "Tiny", props: { Size: [0, 20, 0, 20], TextSize: 8 } });
    const w = lintSpec(s);
    expect(w.some((x) => x.node === "Tiny" && /44px/.test(x.message))).toBe(true);
    expect(w.some((x) => x.node === "Tiny" && /TextSize 8/.test(x.message))).toBe(true);
    expect(w.some((x) => x.node === "ShopPanel")).toBe(false);
  });
});

describe("UI lint: text defaults", () => {
  it("warns when TextSize/Font are unset, and not when set", () => {
    const s = clone();
    s.root.children.push({ class: "TextLabel", name: "Plain", props: { Text: "hi", Size: [1, 0, 0, 20] } });
    const w = lintSpec(s);
    expect(w.some((x) => x.node === "Plain" && /Legacy font/.test(x.message))).toBe(true);
    expect(w.filter((x) => /Legacy font/.test(x.message)).map((x) => x.node)).toEqual(["Plain"]);
  });
});
