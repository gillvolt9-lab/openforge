import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { AssetStore, encodePng } from "@openforge/generation-engine";
import { tmpDir } from "./helpers.js";

const png = (c: number) => encodePng(2, 2, new Uint8Array(16).fill(c));

describe("asset library import, tags, export", () => {
  const mk = () => new AssetStore(Project.open(tmpDir(), { init: true }));
  it("imports, dedupes by content and normalises tags", () => {
    const s = mk();
    const a = s.importFile(png(1), "/x/Gold Icon.png", { tags: [" UI ", "ui", "Gold"] });
    expect(a.duplicate).toBe(false);
    expect(a.asset).toMatchObject({ provider: "import", synthetic: false, category: "image", tags: ["ui", "gold"], license: { name: "unspecified" } });
    expect(s.importFile(png(1), "other.png").duplicate).toBe(true);
    expect(s.list()).toHaveLength(1);
  });
  it("rejects unknown types and files that are not what they claim", () => {
    const s = mk();
    expect(() => s.importFile(png(1), "x.exe")).toThrow(/Unsupported/);
    expect(() => s.importFile(Buffer.from("nope"), "x.png")).toThrow(/not a valid PNG/);
    expect(() => s.importFile(Buffer.from("nope nope nope nope nope"), "x.glb")).toThrow();
  });
  it("exports file plus metadata without ever overwriting", () => {
    const s = mk();
    const { asset } = s.importFile(png(2), "Crate.png");
    const dest = tmpDir();
    const first = s.exportTo(asset.id, dest), second = s.exportTo(asset.id, dest);
    expect(path.basename(first)).toBe("Crate.png");
    expect(second).not.toBe(first);
    expect(fs.readFileSync(first)).toEqual(png(2));
    expect(fs.existsSync(first.replace(/\.png$/, ".openforge.json"))).toBe(true);
  });
});
