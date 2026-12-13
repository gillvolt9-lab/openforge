import { describe, expect, it } from "vitest";
import { blenderCleanup, boxMesh, findBlender, inspectGlb, sphereMesh, writeGlb } from "@openforge/model-tools";

const mat = { name: "Gold", baseColor: [0.83, 0.64, 0.3, 1] as [number, number, number, number], metallic: 1, roughness: 0.35 };

describe("GLB inspection", () => {
  it("reports geometry, scale and materials of a real GLB", () => {
    const r = inspectGlb(writeGlb(boxMesh(1, 2, 3), mat, "Crate"));
    expect(r).toMatchObject({ meshes: 1, primitives: 1, vertices: 24, triangles: 12, attributes: { normals: true, uvs: true } });
    expect(r.sizeMeters!.map((v) => +v.toFixed(3))).toEqual([1, 2, 3]);
    expect(r.materials[0]).toMatchObject({ name: "Gold", metallic: 1, roughness: 0.35 });
    expect(r.issues).toEqual([]);
  });
  it("flags over-budget and absurd scale", () => {
    const dense = inspectGlb(writeGlb(sphereMesh(1, 60), mat), { triangleBudget: 1000 });
    expect(dense.triangles).toBeGreaterThan(1000);
    expect(dense.issues.some((i) => /exceeds the configured budget/.test(i.message))).toBe(true);
    expect(inspectGlb(writeGlb(boxMesh(500, 1, 1), mat)).issues.some((i) => /unit\/scale/.test(i.message))).toBe(true);
  });
  it("rejects files that are not valid GLB", () => {
    expect(() => inspectGlb(Buffer.from("hello world this is not glb at all"))).toThrow(/bad magic/);
    const good = writeGlb(boxMesh(1, 1, 1), mat);
    expect(() => inspectGlb(good.subarray(0, good.length - 8))).toThrow(/length|Truncated/);
    expect(() => inspectGlb(Buffer.alloc(4))).toThrow(/too small/);
  });
});

describe("Blender cleanup (real Blender, skipped if absent)", () => {
  it.skipIf(!findBlender())("decimates a dense mesh and returns a valid, smaller GLB", async () => {
    const input = writeGlb(sphereMesh(1, 64), mat, "Orb");
    const before = inspectGlb(input).triangles;
    const { glb, report } = await blenderCleanup(input, { targetTriangles: 500 });
    const after = inspectGlb(glb);
    expect(report.trianglesBefore).toBe(before);
    expect(after.triangles).toBeLessThan(before / 2);
    expect(Math.abs(after.triangles - report.trianglesAfter)).toBeLessThan(5);
    expect(after.sizeMeters![0]).toBeGreaterThan(1.5); // radius-1 sphere is ~2 m across
    expect(after.issues.filter((i) => i.severity === "error")).toEqual([]);
  }, 120_000);
  it("rejects a missing Blender executable clearly", async () => {
    await expect(blenderCleanup(writeGlb(boxMesh(1, 1, 1), mat), { blender: "/nonexistent/blender" })).rejects.toThrow();
  });
});
