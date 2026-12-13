/** Extract renderable triangle geometry from a GLB for lightweight previews (no textures). */
export interface PreviewMesh { positions: number[]; indices: number[]; truncated: boolean }

const COMP: Record<number, { bytes: number; read: (b: Buffer, o: number) => number }> = {
  5126: { bytes: 4, read: (b, o) => b.readFloatLE(o) },
  5123: { bytes: 2, read: (b, o) => b.readUInt16LE(o) },
  5125: { bytes: 4, read: (b, o) => b.readUInt32LE(o) },
  5121: { bytes: 1, read: (b, o) => b.readUInt8(o) },
};
const NUM: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function extractMesh(data: Uint8Array, maxTriangles = 20000): PreviewMesh {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const jsonLen = buf.readUInt32LE(12);
  const g = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const binStart = 20 + Math.ceil(jsonLen / 4) * 4 + 8;
  const bin = buf.subarray(binStart);
  const read = (accessorIdx: number): number[] => {
    const a = g.accessors[accessorIdx];
    const bv = g.bufferViews[a.bufferView];
    const c = COMP[a.componentType];
    if (!c) throw new Error(`Unsupported component type ${a.componentType}`);
    const n = NUM[a.type]!;
    const stride = bv.byteStride ?? c.bytes * n;
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out: number[] = [];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out.push(c.read(bin, base + i * stride + k * c.bytes));
    return out;
  };
  const positions: number[] = [], indices: number[] = [];
  let truncated = false;
  for (const m of g.meshes ?? []) for (const p of m.primitives ?? []) {
    if ((p.mode ?? 4) !== 4) continue;
    const pos = read(p.attributes.POSITION);
    const idx = p.indices !== undefined ? read(p.indices) : Array.from({ length: pos.length / 3 }, (_, i) => i);
    if ((indices.length + idx.length) / 3 > maxTriangles) { truncated = true; continue; }
    const offset = positions.length / 3;
    positions.push(...pos);
    for (const i of idx) indices.push(i + offset);
  }
  return { positions, indices, truncated };
}
