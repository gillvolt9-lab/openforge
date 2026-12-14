import fs from "node:fs";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { AssetStore, cutout, decodePng, encodePng, processAsset, seamless, split, surfaceMaps, type Raster } from "@openforge/generation-engine";
import { tmpDir } from "./helpers.js";

/** A plain grey canvas with solid squares on it. */
function sheet(size: number, squares: Array<[number, number, number]>, background = [40, 44, 52]): Raster {
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) rgba.set([...background, 255], i * 4);
  for (const [x0, y0, side] of squares) for (let y = y0; y < y0 + side; y++) for (let x = x0; x < x0 + side; x++) rgba.set([220, 170, 40, 255], (y * size + x) * 4);
  return { width: size, height: size, rgba };
}
const alpha = (r: Raster, x: number, y: number) => r.rgba[(y * r.width + x) * 4 + 3]!;

describe("image operations", () => {
  it("decodes what it encodes, and RGB PNGs with row filters", () => {
    const img = sheet(8, [[2, 2, 3]]);
    expect(decodePng(encodePng(8, 8, img.rgba)).rgba).toEqual(img.rgba);
    // 2x2 RGB using the Sub and Up filters, built by hand
    const raw = Buffer.from([1, 10, 20, 30, 5, 5, 5, 2, 1, 1, 1, 1, 1, 1]);
    const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)]); };
    const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
    expect([...decodePng(png).rgba]).toEqual([10, 20, 30, 255, 15, 25, 35, 255, 11, 21, 31, 255, 16, 26, 36, 255]);
    expect(() => decodePng(Buffer.from("not a png"))).toThrow(/PNG/);
  });
  it("cuts out the background and keeps the object", () => {
    const out = cutout(sheet(64, [[20, 20, 24]]));
    expect(alpha(out, 0, 0)).toBe(0);
    expect(alpha(out, 32, 32)).toBe(255);
    expect(alpha(out, 20, 20)).toBe(160); // softened rim
    expect(() => cutout(sheet(64, []))).toThrow(/plain background/);
  });
  it("splits a sheet into sprites in reading order", () => {
    const sprites = split(cutout(sheet(96, [[56, 8, 24], [8, 8, 24], [8, 60, 16]])));
    expect(sprites.map((s) => s.width)).toEqual([32, 32, 24]);
  });
  it("makes edges meet and estimates flat normals for flat input", () => {
    const size = 32, rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) rgba.set([x * 8, y * 8, 0, 255], (y * size + x) * 4);
    const out = seamless({ width: size, height: size, rgba });
    expect(Math.abs(out.rgba[(16 * size) * 4]! - out.rgba[(16 * size + size - 1) * 4]!)).toBeLessThan(16); // was 248
    const { normal } = surfaceMaps(sheet(16, []));
    expect([...normal.rgba.slice(0, 4)]).toEqual([128, 128, 255, 255]);
  });
  it("stores results as derived assets, leaving the original alone", () => {
    const store = new AssetStore(Project.open(tmpDir(), { init: true }));
    const img = sheet(96, [[8, 8, 24], [56, 56, 24]]);
    const { asset } = store.importFile(encodePng(96, 96, img.rgba), "sheet.png");
    const sprites = processAsset(store, asset.id, "split");
    expect(sprites).toHaveLength(2);
    expect(sprites[0]).toMatchObject({ derivedFrom: asset.id, tags: ["sprite"], version: 2 });
    expect(processAsset(store, asset.id, "texture").map((a) => a.tags[0])).toEqual(["color-map", "normal-map", "roughness-map"]);
    expect(fs.readFileSync(store.filePath(asset))).toEqual(encodePng(96, 96, img.rgba));
  });
});
