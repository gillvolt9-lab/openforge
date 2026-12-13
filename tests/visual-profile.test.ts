import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Project, VisualProfile } from "@openforge/core";
import { AssetStore, GenerationEngine, MockImageProvider, encodePng, type ImageProvider } from "@openforge/generation-engine";
import { tmpDir } from "./helpers.js";

const png = (c: number) => encodePng(2, 2, new Uint8Array(16).fill(c));
const mk = () => { const p = Project.open(tmpDir(), { init: true }); return { p, vp: new VisualProfile(p) }; };

describe("VisualProfile", () => {
  it("versions every edit and snapshots history", () => {
    const { p, vp } = mk();
    expect(vp.update({ summary: "dark charcoal and gold" }).version).toBe(1);
    expect(vp.update({ palette: [{ name: "Gold", hex: "#D4A24C", role: "accent" }] }).version).toBe(2);
    expect(fs.existsSync(path.join(p.root, ".openforge/visual-profile/history/v1.json"))).toBe(true);
  });
  it("rejects invalid colours", () => {
    expect(() => mk().vp.update({ palette: [{ name: "x", hex: "red", role: "" }] })).toThrow();
  });
  it("adds references, dedupes by hash, and ranks by tag relevance", () => {
    const { vp } = mk();
    const a = vp.addReference({ data: png(1), ext: "png", kind: "ui", tags: ["inventory", "gold"] });
    const b = vp.addReference({ data: png(2), ext: "png", kind: "building", tags: ["bank"] });
    expect(vp.addReference({ data: png(1), ext: "png", kind: "ui", tags: [] }).id).toBe(a.id);
    const r = vp.retrieve("new inventory icon", { limit: 1 });
    expect(r.references.map((x) => x.id)).toEqual([a.id]);
    expect(vp.retrieve("bank vault").references[0]!.id).toBe(b.id);
  });
  it("refuses non-image references and external files", () => {
    const { vp } = mk();
    expect(() => vp.addReference({ data: png(1), ext: "exe", kind: "other", tags: [] })).toThrow(/Unsupported/);
    expect(() => vp.addReferenceFromProjectFile("../../etc/passwd", "other", [])).toThrow();
  });
  it("is isolated per project", () => {
    const a = mk(); const b = mk();
    a.vp.update({ summary: "A style" });
    a.vp.addReference({ data: png(3), ext: "png", kind: "style", tags: ["x"] });
    expect(b.vp.get().summary).toBe("");
    expect(b.vp.retrieve("x").references).toHaveLength(0);
  });
});

describe("engine applies the visual profile", () => {
  it("augments prompt + negative prompt and records the profile version", async () => {
    const { p, vp } = mk();
    vp.update({ summary: "Dark charcoal with gold accents.", negativeConstraints: ["neon", "cartoon"] });
    const seen: string[] = [];
    const base = new MockImageProvider();
    const spy: ImageProvider = { ...base, capabilities: () => base.capabilities(), testConnection: () => base.testConnection(),
      generateImage: (req, ctx) => { seen.push(`${req.prompt}||${req.negativePrompt}`); return base.generateImage(req, ctx); } };
    const engine = new GenerationEngine(new AssetStore(p), { visualProfile: vp });
    engine.register(spy, { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "inventory icon", size: 16 }).id);
    expect(seen[0]).toContain("Project style: Dark charcoal with gold accents.");
    expect(seen[0]).toContain("neon, cartoon");
    expect(done.assets[0]).toMatchObject({ prompt: "inventory icon", profileVersion: 1 });
    expect(done.assets[0]!.promptSent).toContain("Project style");

    const off = await engine.waitFor(engine.submitImage({ prompt: "plain", size: 16, useVisualProfile: false }).id);
    expect(off.assets[0]!.profileVersion).toBeUndefined();
    expect(seen[1]).toBe("plain||undefined");
  });
  it("does nothing when the profile is empty", async () => {
    const { p, vp } = mk();
    const engine = new GenerationEngine(new AssetStore(p), { visualProfile: vp });
    engine.register(new MockImageProvider(), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x", size: 16 }).id);
    expect(done.assets[0]!.profileVersion).toBeUndefined();
  });
});
