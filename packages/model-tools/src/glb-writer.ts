/** Minimal GLB writer (single mesh, positions/normals/uvs/indices, one PBR material). */

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
}

export interface GlbMaterial { name: string; baseColor: [number, number, number, number]; metallic: number; roughness: number }

const pad4 = (n: number) => Math.ceil(n / 4) * 4;

export function writeGlb(mesh: MeshData, material: GlbMaterial, name = "Mesh"): Buffer {
  const vcount = mesh.positions.length / 3;
  const bytes = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const parts = [bytes(mesh.positions), bytes(mesh.normals), bytes(mesh.uvs), bytes(mesh.indices)];
  const offsets: number[] = [];
  let off = 0;
  for (const p of parts) { offsets.push(off); off += pad4(p.length); }
  const bin = Buffer.alloc(off);
  parts.forEach((p, i) => p.copy(bin, offsets[i]!));
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, mesh.positions[i + k]!); max[k] = Math.max(max[k]!, mesh.positions[i + k]!); }
  const json = {
    asset: { version: "2.0", generator: "OpenForge glb-writer" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0, mode: 4 }] }],
    materials: [{ name: material.name, pbrMetallicRoughness: { baseColorFactor: material.baseColor, metallicFactor: material.metallic, roughnessFactor: material.roughness } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vcount, type: "VEC3", min, max },
      { bufferView: 1, componentType: 5126, count: vcount, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: vcount, type: "VEC2" },
      { bufferView: 3, componentType: 5123, count: mesh.indices.length, type: "SCALAR" },
    ],
    bufferViews: parts.map((p, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: p.length, target: i === 3 ? 34963 : 34962 })),
    buffers: [{ byteLength: bin.length }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(pad4(jsonBuf.length) - jsonBuf.length, 0x20)]);
  const total = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(total, 8);
  const ch = (len: number, type: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  return Buffer.concat([header, ch(jsonBuf.length, 0x4e4f534a), jsonBuf, ch(bin.length, 0x004e4942), bin]);
}

/** An axis-aligned box centred on the origin, with per-face normals and UVs. Sizes in metres. */
export function boxMesh(w: number, h: number, d: number): MeshData {
  const x = w / 2, y = h / 2, z = d / 2;
  const faces: Array<{ n: number[]; v: number[][] }> = [
    { n: [0, 0, 1], v: [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]] },
    { n: [0, 0, -1], v: [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]] },
    { n: [1, 0, 0], v: [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]] },
    { n: [-1, 0, 0], v: [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]] },
    { n: [0, 1, 0], v: [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]] },
    { n: [0, -1, 0], v: [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]] },
  ];
  const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  faces.forEach((f, i) => {
    f.v.forEach((p, k) => { positions.push(...p); normals.push(...f.n); uvs.push(...uv[k]!); });
    const b = i * 4;
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint16Array(indices) };
}

/** A UV sphere (radius in metres) with `seg` longitudinal segments and `seg/2` rings. */
export function sphereMesh(radius: number, seg: number): MeshData {
  const rings = Math.max(2, Math.floor(seg / 2));
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    for (let s = 0; s <= seg; s++) {
      const th = (s / seg) * Math.PI * 2;
      const n = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
      positions.push(n[0]! * radius, n[1]! * radius, n[2]! * radius); normals.push(...n); uvs.push(s / seg, r / rings);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * (seg + 1) + s, b = a + seg + 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  if (positions.length / 3 > 65535) throw new Error("Sphere too dense for 16-bit indices.");
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint16Array(indices) };
}
