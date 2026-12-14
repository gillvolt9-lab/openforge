/**
 * Local image processing for game assets: transparent cut-outs, sprite-sheet splitting and tiling
 * texture maps. No model or network: these are classic pixel operations, so they work best on the
 * clean inputs the art presets ask for (one object on a plain background).
 */
import fs from "node:fs";
import zlib from "node:zlib";
import type { AssetRecord } from "@openforge/shared-types";
import type { AssetStore } from "./asset-store.js";
import { encodePng } from "./png.js";

export interface Raster { width: number; height: number; rgba: Uint8Array }

const MAX_PIXELS = 4096 * 4096;

/** Decode an 8-bit, non-interlaced grey / RGB / RGBA PNG to RGBA. */
export function decodePng(data: Uint8Array): Raster {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) throw new Error("This operation needs a PNG image.");
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20), depth = b[24], type = b[25]!, interlace = b[28];
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (depth !== 8 || !channels || interlace) throw new Error("Only 8-bit, non-interlaced grey/RGB/RGBA PNGs are supported.");
  if (width * height > MAX_PIXELS) throw new Error("Image is larger than 4096x4096.");
  const idat: Buffer[] = [];
  for (let at = 8; at + 8 <= b.length; at += 12 + b.readUInt32BE(at)) {
    if (b.toString("ascii", at + 4, at + 8) === "IDAT") idat.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  }
  const stride = width * channels;
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height });
  if (raw.length < (stride + 1) * height) throw new Error("PNG data is truncated.");
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const left = x >= channels ? px[i - channels]! : 0;
      const up = y ? px[i - stride]! : 0;
      const corner = y && x >= channels ? px[i - stride - channels]! : 0;
      let predicted = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : 0;
      if (filter === 4) {
        const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      px[i] = (raw[y * (stride + 1) + 1 + x]! + predicted) & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels, grey = channels < 3;
    rgba.set([px[s]!, px[s + (grey ? 0 : 1)]!, px[s + (grey ? 0 : 2)]!, channels === 2 || channels === 4 ? px[s + channels - 1]! : 255], i * 4);
  }
  return { width, height, rgba };
}

const distance = (p: Uint8Array, i: number, q: ArrayLike<number>, j = 0) => Math.hypot(p[i]! - q[j]!, p[i + 1]! - q[j + 1]!, p[i + 2]! - q[j + 2]!);

/**
 * Make the background transparent. The background is whatever touches the border and stays close to
 * the border colour, following gentle gradients but stopping at edges.
 */
export function cutout(img: Raster, tolerance = 90, step = 14): Raster {
  const { width, height } = img;
  const rgba = img.rgba.slice();
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);
  const median = [0, 1, 2].map((c) => border.map((i) => img.rgba[i * 4 + c]!).sort((a, b) => a - b)[border.length >> 1]!);

  const gone = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const push = (i: number) => { gone[i] = 1; queue[tail++] = i; };
  for (const i of border) if (!gone[i] && distance(img.rgba, i * 4, median) < tolerance) push(i);
  while (head < tail) {
    const i = queue[head++]!, x = i % width;
    for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (n < 0 || n >= width * height || gone[n]) continue;
      if (distance(img.rgba, n * 4, median) < tolerance && distance(img.rgba, n * 4, img.rgba, i * 4) < step) push(n);
    }
  }
  const removed = tail / (width * height);
  if (removed < 0.05 || removed > 0.97) throw new Error("Could not tell the object from the background. This works on one object against a plain background.");
  for (let i = 0; i < width * height; i++) {
    if (gone[i]) { rgba[i * 4 + 3] = 0; continue; }
    // soften the rim so the edge does not alias
    const x = i % width;
    const open = (x > 0 && gone[i - 1]) || (x < width - 1 && gone[i + 1]) || (i >= width && gone[i - width]) || (i < width * (height - 1) && gone[i + width]);
    if (open) rgba[i * 4 + 3] = Math.min(rgba[i * 4 + 3]!, 160);
  }
  return { width, height, rgba };
}

interface Box { x0: number; y0: number; x1: number; y1: number }

function crop(img: Raster, box: Box, pad: number): Raster {
  const x0 = Math.max(0, box.x0 - pad), y0 = Math.max(0, box.y0 - pad);
  const width = Math.min(img.width - 1, box.x1 + pad) - x0 + 1, height = Math.min(img.height - 1, box.y1 + pad) - y0 + 1;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) rgba.set(img.rgba.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + width) * 4), y * width * 4);
  return { width, height, rgba };
}

/** Cut a transparent sheet into its separate sprites, in reading order. */
export function split(img: Raster, maxSprites = 64): Raster[] {
  const { width, height, rgba } = img;
  const seen = new Uint8Array(width * height);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < width * height; start++) {
    if (seen[start] || rgba[start * 4 + 3]! <= 16) continue;
    const box = { x0: width, y0: height, x1: 0, y1: 0 };
    let area = 0;
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const i = stack.pop()!, x = i % width, y = (i / width) | 0;
      area++;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
      for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (n >= 0 && n < width * height && !seen[n] && rgba[n * 4 + 3]! > 16) { seen[n] = 1; stack.push(n); }
      }
    }
    if (area >= width * height * 0.002) boxes.push(box); // smaller than that is speckle
  }
  // parts that overlap (a gem floating inside a ring) belong to one sprite
  for (let merged = true; merged; ) {
    merged = false;
    for (let a = 0; a < boxes.length; a++) for (let b = boxes.length - 1; b > a; b--) {
      const p = boxes[a]!, q = boxes[b]!;
      if (p.x0 <= q.x1 && q.x0 <= p.x1 && p.y0 <= q.y1 && q.y0 <= p.y1) {
        boxes[a] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
        boxes.splice(b, 1); merged = true;
      }
    }
  }
  const row = (b: Box) => Math.round((b.y0 + b.y1) / 2 / (height / 8));
  return boxes.sort((p, q) => row(p) - row(q) || p.x0 - q.x0).slice(0, maxSprites).map((b) => crop(img, b, 4));
}

/** Cross-fade with a half-offset copy, one axis at a time, so opposite edges meet. */
export function seamless(img: Raster): Raster {
  const { width, height } = img;
  const pass = (src: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const t = Math.abs((2 * (horizontal ? x : y)) / ((horizontal ? width : height) - 1) - 1);
      const w = t * t * (3 - 2 * t);
      const ox = horizontal ? (x + (width >> 1)) % width : x, oy = horizontal ? y : (y + (height >> 1)) % height;
      const i = (y * width + x) * 4, j = (oy * width + ox) * 4;
      for (let c = 0; c < 4; c++) out[i + c] = Math.round(src[i + c]! * (1 - w) + src[j + c]! * w);
    }
    return out;
  };
  return { width, height, rgba: pass(pass(img.rgba, true), false) };
}

/**
 * Normal (OpenGL convention, as Roblox expects) and roughness maps estimated from brightness.
 * An estimate from one photo-like image, not measured surface data.
 */
export function surfaceMaps(img: Raster, strength = 2): { normal: Raster; roughness: Raster } {
  const { width, height, rgba } = img;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) lum[i] = (0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!) / 255;
  const at = (x: number, y: number) => lum[((y + height) % height) * width + ((x + width) % width)]!; // wraps: the input tiles
  const normal = new Uint8Array(width * height * 4), roughness = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) * strength;
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) * strength;
    const length = Math.hypot(dx, dy, 1), i = (y * width + x) * 4;
    normal.set([Math.round((-dx / length + 1) * 127.5), Math.round((dy / length + 1) * 127.5), Math.round((1 / length + 1) * 127.5), 255], i);
    const rough = Math.round((1 - at(x, y) * 0.5) * 255);
    roughness.set([rough, rough, rough, 255], i);
  }
  return { normal: { width, height, rgba: normal }, roughness: { width, height, rgba: roughness } };
}

/** Resize by averaging each destination pixel's source area (`hard` picks the nearest pixel instead). */
export function resize(img: Raster, width: number, height: number, hard = false): Raster {
  const rgba = new Uint8Array(width * height * 4);
  const sx = img.width / width, sy = img.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = Math.floor(x * sx), y0 = Math.floor(y * sy);
    const x1 = hard ? x0 + 1 : Math.max(x0 + 1, Math.ceil((x + 1) * sx)), y1 = hard ? y0 + 1 : Math.max(y0 + 1, Math.ceil((y + 1) * sy));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let v = y0; v < Math.min(y1, img.height); v++) for (let u = x0; u < Math.min(x1, img.width); u++) {
      const i = (v * img.width + u) * 4, alpha = img.rgba[i + 3]!;
      r += img.rgba[i]! * alpha; g += img.rgba[i + 1]! * alpha; b += img.rgba[i + 2]! * alpha; a += alpha; n++;
    }
    rgba.set(a ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / n)] : [0, 0, 0, 0], (y * width + x) * 4);
  }
  return { width, height, rgba };
}

/** Transparent outside the inscribed circle, as Roblox shows badges and game passes. */
export function circle(img: Raster): Raster {
  const rgba = img.rgba.slice();
  const cx = (img.width - 1) / 2, cy = (img.height - 1) / 2, radius = Math.min(img.width, img.height) / 2;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const inside = Math.max(0, Math.min(1, radius - Math.hypot(x - cx, y - cy))); // one soft pixel at the rim
    const i = (y * img.width + x) * 4 + 3;
    rgba[i] = Math.round(rgba[i]! * inside);
  }
  return { ...img, rgba };
}

/** Turn a render into the shape its asset type needs. Anything that is not a readable PNG is left as made. */
export function finishImage(data: Uint8Array, preset: string): { data: Uint8Array; width: number; height: number } | undefined {
  if (preset !== "badge" && preset !== "gamepass" && preset !== "pixel") return undefined;
  let img: Raster;
  try { img = decodePng(data); } catch { return undefined; }
  let out: Raster;
  if (preset === "pixel") {
    let subject = img;
    try { subject = cutout(img); } catch { /* already transparent, or a busy background: keep it */ }
    out = resize(resize(subject, 64, 64), 512, 512, true);
  } else {
    out = circle(resize(img, 512, 512));
  }
  return { data: encodePng(out.width, out.height, out.rgba), width: out.width, height: out.height };
}

export const ASSET_OPERATIONS = ["cutout", "split", "texture"] as const;
export type AssetOperation = (typeof ASSET_OPERATIONS)[number];

/** Run an operation on a library image; results are new assets that point back at it. */
export function processAsset(store: AssetStore, id: string, operation: AssetOperation): AssetRecord[] {
  const parent = store.get(id);
  if (!parent || parent.category !== "image") throw new Error("Select an image asset.");
  const img = decodePng(fs.readFileSync(store.filePath(parent)));
  const save = (r: Raster, tag: string) => {
    const made = store.addDerived(parent, { data: encodePng(r.width, r.height, r.rgba), format: "png", width: r.width, height: r.height, model: operation, category: "image", license: parent.license }, "openforge-image-ops");
    return store.setTags(made.id, [...parent.tags, tag]);
  };
  const transparent = () => img.rgba.some((v, i) => i % 4 === 3 && v < 16);
  if (operation === "cutout") return [save(cutout(img), "cutout")];
  if (operation === "split") {
    const sprites = split(transparent() ? img : cutout(img));
    if (sprites.length < 2) throw new Error("Only one object found; there is nothing to split.");
    return sprites.map((s) => save(s, "sprite"));
  }
  const tile = seamless(img);
  const maps = surfaceMaps(tile);
  return [save(tile, "color-map"), save(maps.normal, "normal-map"), save(maps.roughness, "roughness-map")];
}
