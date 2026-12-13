/** Inspection of binary glTF (GLB 2.0) files: geometry, scale, materials, textures, optimisation issues. */

export interface GlbReport {
  valid: true;
  generator?: string;
  meshes: number;
  primitives: number;
  vertices: number;
  triangles: number;
  /** World-space bounding box size in metres (glTF units), after node transforms. */
  sizeMeters: [number, number, number] | null;
  materials: Array<{ name: string; baseColor?: [number, number, number, number]; metallic?: number; roughness?: number; textures: string[] }>;
  textures: Array<{ index: number; mime?: string; width?: number; height?: number }>;
  attributes: { normals: boolean; uvs: boolean; vertexColors: boolean };
  issues: Array<{ severity: "error" | "warning"; message: string }>;
}

export interface InspectOptions {
  /** Triangle budget used for the over-budget warning (configurable; no platform limit is assumed). */
  triangleBudget?: number;
}

type J = Record<string, any>;
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function parseChunks(buf: Buffer): { json: J; bin?: Buffer } {
  if (buf.length < 20) throw new Error("File too small to be a GLB.");
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error("Not a GLB file (bad magic).");
  if (buf.readUInt32LE(4) !== 2) throw new Error(`Unsupported glTF version ${buf.readUInt32LE(4)}.`);
  const total = buf.readUInt32LE(8);
  if (total !== buf.length) throw new Error(`GLB length field (${total}) does not match file size (${buf.length}).`);
  let off = 12;
  let json: J | undefined;
  let bin: Buffer | undefined;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (data.length !== len) throw new Error("Truncated GLB chunk.");
    if (type === 0x4e4f534a && !json) json = JSON.parse(data.toString("utf8"));
    else if (type === 0x004e4942 && !bin) bin = data;
    off = Math.ceil((off + 8 + len) / 4) * 4;
  }
  if (!json) throw new Error("GLB has no JSON chunk.");
  return { json, bin };
}

const mul = (a: number[], b: number[]) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};
const trs = (n: J): number[] => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
};

function pngSize(b: Buffer): { width: number; height: number } | undefined {
  return b.length > 24 && b.readUInt32BE(0) === 0x89504e47 ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : undefined;
}

export function inspectGlb(data: Uint8Array, opts: InspectOptions = {}): GlbReport {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const { json: g, bin } = parseChunks(buf);
  const issues: GlbReport["issues"] = [];
  const accessors: J[] = g.accessors ?? [];
  const meshes: J[] = g.meshes ?? [];
  let vertices = 0, triangles = 0, primitives = 0;
  let normals = true, uvs = true, colors = false;

  const meshStats = meshes.map((m) => {
    let v = 0, t = 0;
    for (const p of m.primitives ?? []) {
      primitives++;
      const pos = accessors[p.attributes?.POSITION];
      if (!pos) { issues.push({ severity: "error", message: "A primitive has no POSITION attribute." }); continue; }
      v += pos.count;
      const mode = p.mode ?? 4;
      const count = p.indices !== undefined ? accessors[p.indices]?.count ?? 0 : pos.count;
      if (mode === 4) t += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) t += Math.max(0, count - 2);
      else issues.push({ severity: "warning", message: `Primitive mode ${mode} (points/lines) is not renderable as a mesh.` });
      if (p.attributes.NORMAL === undefined) normals = false;
      if (p.attributes.TEXCOORD_0 === undefined) uvs = false;
      if (p.attributes.COLOR_0 !== undefined) colors = true;
    }
    return { v, t };
  });

  // World bounding box from POSITION min/max (required by the spec) through the node hierarchy.
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const nodes: J[] = g.nodes ?? [];
  const visit = (idx: number, parent: number[], seen: Set<number>) => {
    if (seen.has(idx)) return;
    const n = nodes[idx];
    if (!n) return;
    const world = mul(parent, trs(n));
    if (n.mesh !== undefined) {
      const ms = meshStats[n.mesh];
      if (ms) { vertices += ms.v; triangles += ms.t; }
      for (const p of meshes[n.mesh]?.primitives ?? []) {
        const pos = accessors[p.attributes?.POSITION];
        if (!pos?.min || !pos?.max) continue;
        for (const cx of [pos.min[0], pos.max[0]]) for (const cy of [pos.min[1], pos.max[1]]) for (const cz of [pos.min[2], pos.max[2]]) {
          const wx = world[0]! * cx + world[4]! * cy + world[8]! * cz + world[12]!;
          const wy = world[1]! * cx + world[5]! * cy + world[9]! * cz + world[13]!;
          const wz = world[2]! * cx + world[6]! * cy + world[10]! * cz + world[14]!;
          min = [Math.min(min[0]!, wx), Math.min(min[1]!, wy), Math.min(min[2]!, wz)];
          max = [Math.max(max[0]!, wx), Math.max(max[1]!, wy), Math.max(max[2]!, wz)];
        }
      }
    }
    const next = new Set(seen).add(idx);
    for (const c of n.children ?? []) visit(c, world, next);
  };
  const scene = g.scenes?.[g.scene ?? 0];
  const roots: number[] = scene?.nodes ?? (nodes.length ? nodes.map((_: J, i: number) => i) : []);
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of roots) visit(r, ID, new Set());
  if (nodes.length === 0 && meshes.length) { vertices = meshStats.reduce((a, m) => a + m.v, 0); triangles = meshStats.reduce((a, m) => a + m.t, 0); }
  const sizeMeters = Number.isFinite(min[0]!) ? ([max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!] as [number, number, number]) : null;

  const textures = ((g.textures ?? []) as J[]).map((t, index) => {
    const img = (g.images ?? [])[t.source];
    let size: { width: number; height: number } | undefined;
    if (img?.bufferView !== undefined && bin) {
      const bv = (g.bufferViews ?? [])[img.bufferView];
      if (bv) size = pngSize(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength));
    }
    return { index, mime: img?.mimeType as string | undefined, ...size };
  });
  const materials = ((g.materials ?? []) as J[]).map((m, i) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const tex: string[] = [];
    if (pbr.baseColorTexture) tex.push("baseColor");
    if (pbr.metallicRoughnessTexture) tex.push("metallicRoughness");
    if (m.normalTexture) tex.push("normal");
    if (m.occlusionTexture) tex.push("occlusion");
    if (m.emissiveTexture) tex.push("emissive");
    return { name: m.name ?? `material_${i}`, baseColor: pbr.baseColorFactor, metallic: pbr.metallicFactor, roughness: pbr.roughnessFactor, textures: tex };
  });

  const budget = opts.triangleBudget ?? 20000;
  if (meshes.length === 0) issues.push({ severity: "error", message: "The file contains no meshes." });
  if (triangles > budget) issues.push({ severity: "warning", message: `${triangles} triangles exceeds the configured budget of ${budget}.` });
  if (meshes.length && !normals) issues.push({ severity: "warning", message: "Some primitives have no normals; shading will be wrong or flat." });
  if (meshes.length && !uvs) issues.push({ severity: "warning", message: "Some primitives have no UV coordinates; textures cannot be applied." });
  if (sizeMeters && sizeMeters.some((s) => s > 100)) issues.push({ severity: "warning", message: `Model is ${sizeMeters.map((s) => s.toFixed(1)).join("×")} m: likely a unit/scale error.` });
  if (sizeMeters && sizeMeters.every((s) => s < 0.01)) issues.push({ severity: "warning", message: "Model is under 1 cm in every axis: likely a unit/scale error." });
  for (const t of textures) if (t.width && t.height && (t.width > 2048 || t.height > 2048)) issues.push({ severity: "warning", message: `Texture ${t.index} is ${t.width}×${t.height}; consider downscaling.` });
  for (const a of accessors) if (a.componentType !== undefined && !COMPONENT_BYTES[a.componentType]) issues.push({ severity: "error", message: `Unknown accessor component type ${a.componentType}.` });

  return { valid: true, generator: g.asset?.generator, meshes: meshes.length, primitives, vertices, triangles, sizeMeters, materials, textures, attributes: { normals, uvs, vertexColors: colors }, issues };
}
