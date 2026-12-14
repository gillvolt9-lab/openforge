import { describe, expect, it } from "vitest";
import { MOTIONS, MOTION_NAMES, RIGS, bake, designAnimation, generateAnimation, validateAnimation } from "@openforge/ui-builder";

describe("motion quality", () => {
  it("every library motion is a valid spec that bakes and generates", () => {
    for (const motion of MOTION_NAMES) for (const speed of [0.25, 1, 2]) {
      const spec = designAnimation({ motion, speed, intensity: 1.6 });
      expect(generateAnimation(spec).script.length, motion).toBeLessThan(180_000); // Studio caps a script at 200,000
      expect(() => validateAnimation({ ...spec, keyframes: bake(spec) }), motion).not.toThrow();
      for (const key of spec.keyframes) for (const part of Object.keys(key.poses)) expect(Object.keys(RIGS.R15)).toContain(part);
    }
  });
  it("loops close exactly, so they repeat without a jolt", () => {
    for (const motion of MOTION_NAMES.filter((m) => MOTIONS[m].loop)) {
      const spec = designAnimation({ motion });
      expect(spec.keyframes.at(-1)!.poses, motion).toEqual(spec.keyframes[0]!.poses);
      const frames = bake(spec);
      expect(frames.at(-1)!.poses, motion).toEqual(frames[0]!.poses);
    }
  });
  it("eases through key poses without overshooting them", () => {
    const at = (x: number) => ({ Head: { rotation: [x, 0, 0] as [number, number, number] } });
    const frames = bake({ loop: false, keyframes: [{ time: 0, poses: at(0) }, { time: 1, poses: at(90) }, { time: 2, poses: at(90) }] });
    const x = frames.map((f) => f.poses.Head!.rotation![0]);
    expect(Math.max(...x)).toBeLessThanOrEqual(90);
    expect(x[2]! - x[1]!).toBeLessThan(x[16]! - x[15]!); // slow start, fast middle
    expect(x.at(-1)).toBe(90); // the lagging part still arrives
  });
  it("trails the far joints behind the near ones", () => {
    const pose = (x: number) => ({ RightUpperArm: { rotation: [x, 0, 0] as [number, number, number] }, RightHand: { rotation: [x, 0, 0] as [number, number, number] } });
    const mid = bake({ loop: false, keyframes: [{ time: 0, poses: pose(0) }, { time: 1, poses: pose(100) }] })[15]!.poses;
    expect(mid.RightHand!.rotation![0]).toBeLessThan(mid.RightUpperArm!.rotation![0]);
  });
  it("leaves unsmoothed specs exactly as written", () => {
    const spec = { schemaVersion: 1, name: "a", rig: "R15", keyframes: [{ time: 0, poses: { Head: { rotation: [0, 0, 0] } } }, { time: 1, poses: { Head: { rotation: [9, 0, 0] } } }] };
    expect(generateAnimation(spec).script.match(/time = /g)).toHaveLength(2);
    expect(generateAnimation({ ...spec, smooth: true }).script.match(/time = /g)!.length).toBeGreaterThan(25);
  });
});
