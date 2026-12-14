/**
 * Motion quality for animations.
 *
 * `bake` turns a few key poses into dense frames along smooth curves, with the far joints trailing
 * the near ones, so motion accelerates, settles and follows through instead of moving at one speed.
 * `MOTIONS` are hand-authored R15 key poses with anticipation, overshoot and weight shifts.
 */
import { z } from "zod";
import type { AnimationSpec } from "./animation.js";

type V = [number, number, number];
type Pose = { rotation?: V; position?: V };
type Frame = { time: number; poses: Record<string, Pose> };

/** How far behind the body each part arrives, in seconds. */
const LAG: Record<string, number> = {
  UpperTorso: 0.015, Head: 0.05, LeftUpperArm: 0.025, RightUpperArm: 0.025,
  LeftLowerArm: 0.05, RightLowerArm: 0.05, LeftHand: 0.075, RightHand: 0.075,
};
const MAX_FRAMES = 300;
const ZERO: V = [0, 0, 0];

/**
 * Monotone cubic (Fritsch-Carlson) through `points`: smooth speed through passing poses, a natural
 * settle at every extreme, and never past an authored pose. `period` makes the curve wrap.
 */
function curve(points: Array<[number, number]>, period?: number): (t: number) => number {
  let p = points;
  if (period && p.length > 1) {
    const last = p.at(-1)![0] >= period - 1e-6 ? p.slice(0, -1) : p; // a closing copy of the first pose
    p = [...last.slice(-2).map(([t, v]): [number, number] => [t - period, v]), ...last, ...last.slice(0, 2).map(([t, v]): [number, number] => [t + period, v])];
  }
  const n = p.length;
  if (n === 1) return () => p[0]![1];
  const slope = p.slice(1).map(([t, v], i) => (v - p[i]![1]) / (t - p[i]![0]));
  const tangent = p.map((_, i) => {
    if (i === 0 || i === n - 1) return 0; // ease out of the first pose and into the last
    const a = slope[i - 1]!, b = slope[i]!;
    if (a * b <= 0) return 0;
    const h0 = p[i]![0] - p[i - 1]![0], h1 = p[i + 1]![0] - p[i]![0];
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
  });
  return (t) => {
    if (t <= p[0]![0]) return p[0]![1];
    if (t >= p[n - 1]![0]) return p[n - 1]![1];
    let i = 0;
    while (p[i + 1]![0] < t) i++;
    const h = p[i + 1]![0] - p[i]![0], s = (t - p[i]![0]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p[i]![1] + (s3 - 2 * s2 + s) * h * tangent[i]! + (-2 * s3 + 3 * s2) * p[i + 1]![1] + (s3 - s2) * h * tangent[i + 1]!;
  };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Dense, smoothed frames for a spec. Single-frame specs are returned unchanged. */
export function bake(spec: Pick<AnimationSpec, "keyframes" | "loop">, fps = 30): Frame[] {
  const keys = spec.keyframes as Frame[];
  const length = keys.at(-1)!.time;
  if (keys.length < 2 || length <= 0) return keys;
  const parts = [...new Set(keys.flatMap((k) => Object.keys(k.poses)))];
  const period = spec.loop ? length : undefined;
  const tracks = parts.map((part) => {
    const keyed = keys.filter((k) => k.poses[part]);
    const channel = (kind: "rotation" | "position", axis: number) => curve(keyed.map((k): [number, number] => [k.time, k.poses[part]![kind]?.[axis] ?? 0]), period);
    const moves = keyed.some((k) => k.poses[part]!.position);
    return { part, rotation: [0, 1, 2].map((a) => channel("rotation", a)), position: moves ? [0, 1, 2].map((a) => channel("position", a)) : undefined };
  });
  const tail = spec.loop ? 0 : Math.max(0, ...parts.map((p) => LAG[p] ?? 0));
  const total = length + tail;
  const count = Math.min(MAX_FRAMES - 1, Math.max(1, Math.ceil(total * fps)));
  return Array.from({ length: count + 1 }, (_, i) => {
    const time = (total * i) / count;
    const poses = Object.fromEntries(tracks.map(({ part, rotation, position }) => {
      const lagged = time - (LAG[part] ?? 0);
      const at = spec.loop ? ((lagged % length) + length) % length : Math.min(length, Math.max(0, lagged));
      const pose: Pose = { rotation: rotation.map((f) => round(f(at))) as V };
      if (position) pose.position = position.map((f) => round(f(at))) as V;
      return [part, pose];
    }));
    // the last frame of a loop must equal the first, so it repeats without a jolt
    return { time: round(time), poses };
  }).map((frame, i, all) => (spec.loop && i === all.length - 1 ? { time: frame.time, poses: all[0]!.poses } : frame));
}

// ---- authored motions -------------------------------------------------------------------------
// Short joint names. Angles are degrees: +X swings a limb forward, -X bends a knee, -X leans the
// torso or head forward, +Z lifts the right arm out, -Z lifts the left, +Y turns to the left.
const JOINT = {
  hip: "LowerTorso", chest: "UpperTorso", head: "Head",
  la: "LeftUpperArm", le: "LeftLowerArm", lh: "LeftHand", ra: "RightUpperArm", re: "RightLowerArm", rh: "RightHand",
  ll: "LeftUpperLeg", lk: "LeftLowerLeg", lf: "LeftFoot", rl: "RightUpperLeg", rk: "RightLowerLeg", rf: "RightFoot",
} as const;
type Short = Partial<Record<keyof typeof JOINT, V>> & { y?: number };

/** Bend both legs by `a` degrees with the feet staying under the body. */
const crouch = (a: number): Short => ({ y: -1.8 * (1 - Math.cos((a * Math.PI) / 180)), ll: [a, 0, 0], lk: [-2 * a, 0, 0], lf: [a, 0, 0], rl: [a, 0, 0], rk: [-2 * a, 0, 0], rf: [a, 0, 0] });
const stand: Short = { ...crouch(0), hip: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], la: [0, 0, -5], ra: [0, 0, 5], le: [8, 0, 0], re: [8, 0, 0], lh: ZERO, rh: ZERO };
const k = (time: number, ...layers: Short[]): [number, Short] => [time, Object.assign({}, ...layers)];

/** One half of a stride; `mirror` swaps the sides for the other half. */
const mirror = (p: Short): Short => {
  const flip = (v: V | undefined): V | undefined => (v ? [v[0], -v[1], -v[2]] : undefined);
  const out: Short = { y: p.y, hip: flip(p.hip), chest: flip(p.chest), head: flip(p.head), la: flip(p.ra), ra: flip(p.la), le: flip(p.re), re: flip(p.le), lh: flip(p.rh), rh: flip(p.lh), ll: flip(p.rl), rl: flip(p.ll), lk: flip(p.rk), rk: flip(p.lk), lf: flip(p.rf), rf: flip(p.lf) };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Short;
};
function stride(period: number, contact: Short, down: Short, passing: Short, up: Short): Array<[number, Short]> {
  const half = [contact, down, passing, up];
  return [...half.map((p, i) => k((period * i) / 8, p)), ...half.map((p, i) => k(period / 2 + (period * i) / 8, mirror(p))), k(period, contact)];
}

export const MOTION_NAMES = ["idle", "walk", "run", "jump", "wave", "cheer", "dance", "punch", "slash", "throw", "hit", "fall", "point", "bow"] as const;
export type MotionName = (typeof MOTION_NAMES)[number];

interface Motion { loop: boolean; priority: AnimationSpec["priority"]; keys: Array<[number, Short]> }

export const MOTIONS: Record<MotionName, Motion> = {
  idle: { loop: true, priority: "Idle", keys: [
    k(0, stand), k(1.2, stand, crouch(5), { chest: [2.5, 2, 0], head: [-1.5, -3, 0], la: [2, 0, -8], ra: [2, 0, 8], le: [12, 0, 0], re: [12, 0, 0] }),
    k(2.4, stand, { chest: [-1, 0, 0], head: [1, 2, 0] }), k(3.4, stand, crouch(4), { chest: [1.5, -2, 0], la: [1, 0, -7], ra: [1, 0, 7] }), k(4.4, stand),
  ] },
  walk: { loop: true, priority: "Movement", keys: stride(1.05,
    { y: -0.06, hip: [0, 6, 0], chest: [-4, -10, 0], head: [2, 4, 0], ll: [32, 0, 0], lk: [-6, 0, 0], lf: [8, 0, 0], rl: [-26, 0, 0], rk: [-18, 0, 0], rf: [-12, 0, 0], la: [-28, 0, -6], ra: [30, 0, 6], le: [12, 0, 0], re: [32, 0, 0] },
    { y: -0.14, hip: [0, 3, 2], chest: [-5, -5, -1], head: [3, 2, 0], ll: [24, 0, 0], lk: [-22, 0, 0], lf: [0, 0, 0], rl: [-14, 0, 0], rk: [-48, 0, 0], rf: [-8, 0, 0], la: [-18, 0, -6], ra: [20, 0, 6], le: [14, 0, 0], re: [26, 0, 0] },
    { y: 0.02, hip: [0, 0, 3], chest: [-4, 0, -2], head: [2, 0, 1], ll: [2, 0, 0], lk: [-4, 0, 0], lf: [2, 0, 0], rl: [8, 0, 0], rk: [-62, 0, 0], rf: [6, 0, 0], la: [-2, 0, -7], ra: [4, 0, 7], le: [18, 0, 0], re: [20, 0, 0] },
    { y: 0.08, hip: [0, -3, 1], chest: [-3, 5, -1], head: [1, -2, 0], ll: [-14, 0, 0], lk: [-6, 0, 0], lf: [8, 0, 0], rl: [28, 0, 0], rk: [-36, 0, 0], rf: [8, 0, 0], la: [16, 0, -6], ra: [-14, 0, 6], le: [26, 0, 0], re: [14, 0, 0] }) },
  run: { loop: true, priority: "Movement", keys: stride(0.66,
    { y: -0.12, hip: [-6, 10, 0], chest: [-12, -18, 0], head: [12, 8, 0], ll: [52, 0, 0], lk: [-28, 0, 0], lf: [6, 0, 0], rl: [-30, 0, 0], rk: [-55, 0, 0], rf: [-18, 0, 0], la: [-48, 0, -8], ra: [62, 0, 8], le: [72, 0, 0], re: [96, 0, 0] },
    { y: -0.3, hip: [-8, 4, 2], chest: [-14, -8, 0], head: [14, 3, 0], ll: [38, 0, 0], lk: [-58, 0, 0], lf: [16, 0, 0], rl: [-8, 0, 0], rk: [-104, 0, 0], rf: [-6, 0, 0], la: [-30, 0, -8], ra: [40, 0, 8], le: [80, 0, 0], re: [90, 0, 0] },
    { y: 0, hip: [-6, 0, 3], chest: [-12, 2, -2], head: [12, -1, 0], ll: [2, 0, 0], lk: [-30, 0, 0], lf: [10, 0, 0], rl: [40, 0, 0], rk: [-116, 0, 0], rf: [10, 0, 0], la: [4, 0, -8], ra: [6, 0, 8], le: [84, 0, 0], re: [84, 0, 0] },
    { y: 0.24, hip: [-4, -6, 1], chest: [-10, 12, 0], head: [10, -5, 0], ll: [-34, 0, 0], lk: [-20, 0, 0], lf: [-10, 0, 0], rl: [62, 0, 0], rk: [-72, 0, 0], rf: [8, 0, 0], la: [44, 0, -8], ra: [-34, 0, 8], le: [96, 0, 0], re: [72, 0, 0] }) },
  jump: { loop: false, priority: "Action", keys: [
    k(0, stand),
    k(0.22, stand, crouch(52), { chest: [-26, 0, 0], head: [14, 0, 0], la: [-55, 0, -14], ra: [-55, 0, 14], le: [28, 0, 0], re: [28, 0, 0] }),
    k(0.34, stand, { y: 0.35, chest: [6, 0, 0], head: [6, 0, 0], la: [110, 0, -16], ra: [110, 0, 16], le: [20, 0, 0], re: [20, 0, 0], lf: [-30, 0, 0], rf: [-30, 0, 0] }),
    k(0.6, stand, { y: 1.5, chest: [8, 0, 0], head: [-4, 0, 0], la: [165, 0, -22], ra: [165, 0, 22], ll: [48, 0, 0], lk: [-86, 0, 0], rl: [22, 0, 0], rk: [-52, 0, 0] }),
    k(0.86, stand, { y: 0.3, chest: [-4, 0, 0], la: [95, 0, -34], ra: [95, 0, 34], ll: [14, 0, 0], lk: [-16, 0, 0], rl: [8, 0, 0], rk: [-12, 0, 0] }),
    k(1.0, stand, crouch(48), { chest: [-24, 0, 0], head: [12, 0, 0], la: [44, 0, -30], ra: [44, 0, 30], le: [46, 0, 0], re: [46, 0, 0] }),
    k(1.22, stand, crouch(14), { chest: [-6, 0, 0], la: [10, 0, -10], ra: [10, 0, 10] }),
    k(1.45, stand),
  ] },
  wave: { loop: true, priority: "Action", keys: [
    k(0, stand, { chest: [0, 0, 4], head: [0, -8, 8], ra: [0, 0, 148], re: [0, 0, 22], rh: [0, 0, 14], la: [4, 0, -12] }),
    k(0.3, stand, crouch(6), { chest: [0, -3, 6], head: [0, -10, 11], ra: [0, 0, 138], re: [0, 0, -34], rh: [0, 0, -18], la: [2, 0, -16] }),
    k(0.6, stand, { chest: [0, 0, 4], head: [0, -8, 8], ra: [0, 0, 148], re: [0, 0, 22], rh: [0, 0, 14], la: [4, 0, -12] }),
    k(0.9, stand, crouch(6), { chest: [0, -3, 6], head: [0, -10, 11], ra: [0, 0, 138], re: [0, 0, -34], rh: [0, 0, -18], la: [2, 0, -16] }),
    k(1.2, stand, { chest: [0, 0, 4], head: [0, -8, 8], ra: [0, 0, 148], re: [0, 0, 22], rh: [0, 0, 14], la: [4, 0, -12] }),
  ] },
  cheer: { loop: true, priority: "Action", keys: [
    k(0, stand, crouch(34), { chest: [-10, 0, 0], head: [6, 0, 0], la: [40, 0, -30], ra: [40, 0, 30], le: [100, 0, 0], re: [100, 0, 0] }),
    k(0.24, stand, { y: 0.55, chest: [10, 0, 0], head: [14, 0, 0], la: [0, 0, -162], ra: [0, 0, 162], le: [6, 0, 0], re: [6, 0, 0], ll: [8, 0, -8], rl: [8, 0, 8], lk: [-24, 0, 0], rk: [-24, 0, 0] }),
    k(0.42, stand, { y: 0.7, chest: [12, 0, 0], head: [16, 0, 0], la: [0, 0, -150], ra: [0, 0, 150], le: [22, 0, 0], re: [22, 0, 0], ll: [14, 0, -10], rl: [14, 0, 10], lk: [-36, 0, 0], rk: [-36, 0, 0] }),
    k(0.8, stand, crouch(34), { chest: [-10, 0, 0], head: [6, 0, 0], la: [40, 0, -30], ra: [40, 0, 30], le: [100, 0, 0], re: [100, 0, 0] }),
  ] },
  dance: { loop: true, priority: "Action", keys: [
    ...[0, 1].flatMap((bar): Array<[number, Short]> => {
      const side: Short[] = [
        { y: -0.22, hip: [0, 14, 8], chest: [-4, -20, -10], head: [-4, 10, 8], la: [30, 0, -70], le: [80, 0, 0], ra: [20, 0, 24], re: [110, 0, 0], ll: [14, 0, -4], lk: [-30, 0, 0], lf: [16, 0, 0], rl: [4, 0, 6], rk: [-8, 0, 0], rf: [4, 0, 0] },
        { y: 0.04, hip: [0, 2, 0], chest: [4, -2, 0], head: [6, 0, 0], la: [50, 0, -40], le: [96, 0, 0], ra: [50, 0, 40], re: [96, 0, 0], ll: [2, 0, -3], lk: [-6, 0, 0], lf: [2, 0, 0], rl: [2, 0, 3], rk: [-6, 0, 0], rf: [2, 0, 0] },
      ];
      return [k(bar, bar ? mirror(side[0]!) : side[0]!), k(bar + 0.25, bar ? mirror(side[1]!) : side[1]!), k(bar + 0.5, bar ? mirror(side[0]!) : side[0]!, { y: -0.14 }), k(bar + 0.75, bar ? mirror(side[1]!) : side[1]!, { la: [0, 0, -140], ra: [0, 0, 140], le: [24, 0, 0], re: [24, 0, 0] })];
    }),
    k(2, { y: -0.22, hip: [0, 14, 8], chest: [-4, -20, -10], head: [-4, 10, 8], la: [30, 0, -70], le: [80, 0, 0], ra: [20, 0, 24], re: [110, 0, 0], ll: [14, 0, -4], lk: [-30, 0, 0], lf: [16, 0, 0], rl: [4, 0, 6], rk: [-8, 0, 0], rf: [4, 0, 0] }),
  ] },
  punch: { loop: false, priority: "Action", keys: (() => {
    const guard: Short = { ...crouch(14), chest: [-6, -8, 0], head: [2, 8, 0], la: [42, 0, -8], le: [112, 0, 0], ra: [28, 0, 10], re: [118, 0, 0], ll: [26, 0, -4], rl: [-4, 0, 4] };
    return [
      k(0, stand), k(0.16, stand, guard),
      k(0.34, stand, guard, crouch(20), { hip: [0, -18, 0], chest: [-2, -34, 0], head: [2, 40, 0], ra: [-28, 0, 22], re: [126, 0, 0], la: [62, 0, -10], le: [80, 0, 0] }),
      k(0.42, stand, guard, { y: -0.2, hip: [-4, 16, 0], chest: [-14, 34, 0], head: [8, -30, 0], ra: [96, 0, 4], re: [4, 0, 0], la: [16, 0, -14], le: [120, 0, 0], ll: [40, 0, -4], lk: [-42, 0, 0], rl: [-24, 0, 4], rk: [-10, 0, 0] }),
      k(0.52, stand, guard, { y: -0.22, hip: [-4, 19, 0], chest: [-16, 40, 0], head: [8, -36, 0], ra: [102, 0, -6], re: [0, 0, 0], la: [10, 0, -16], le: [122, 0, 0], ll: [42, 0, -4], lk: [-46, 0, 0], rl: [-26, 0, 4], rk: [-10, 0, 0] }),
      k(0.78, stand, guard), k(1.05, stand),
    ];
  })() },
  slash: { loop: false, priority: "Action", keys: [
    k(0, stand),
    k(0.34, stand, crouch(18), { hip: [0, -22, 0], chest: [10, -38, -6], head: [-4, 46, 0], ra: [150, 0, 46], re: [52, 0, 0], rh: [20, 0, 0], la: [50, 0, -22], le: [60, 0, 0], ll: [30, 0, -4], rl: [-14, 0, 6] }),
    k(0.46, stand, crouch(30), { hip: [-6, 14, 0], chest: [-18, 26, 6], head: [10, -22, 0], ra: [62, 0, -14], re: [10, 0, 0], rh: [-16, 0, 0], la: [-12, 0, -34], le: [40, 0, 0], ll: [52, 0, -4], lk: [-66, 0, 0], rl: [-24, 0, 6] }),
    k(0.58, stand, crouch(34), { hip: [-8, 26, 0], chest: [-24, 46, 10], head: [14, -40, 0], ra: [8, 0, -44], re: [16, 0, 0], rh: [-24, 0, 0], la: [-30, 0, -44], le: [34, 0, 0], ll: [56, 0, -4], lk: [-72, 0, 0], rl: [-28, 0, 6] }),
    k(0.82, stand, crouch(28), { hip: [-6, 20, 0], chest: [-18, 36, 8], head: [10, -30, 0], ra: [14, 0, -34], re: [24, 0, 0], la: [-16, 0, -30], ll: [48, 0, -4], lk: [-60, 0, 0], rl: [-20, 0, 6] }),
    k(1.2, stand),
  ] },
  throw: { loop: false, priority: "Action", keys: [
    k(0, stand),
    k(0.4, stand, crouch(16), { hip: [6, -26, 0], chest: [20, -34, 0], head: [-12, 44, 0], ra: [178, 0, 26], re: [72, 0, 0], la: [86, 0, -14], le: [20, 0, 0], ll: [38, 0, -4], lk: [-30, 0, 0], rl: [-16, 0, 6] }),
    k(0.52, stand, { y: -0.14, hip: [-8, 14, 0], chest: [-20, 24, 0], head: [14, -20, 0], ra: [104, 0, 10], re: [8, 0, 0], rh: [-22, 0, 0], la: [10, 0, -24], le: [70, 0, 0], ll: [34, 0, -4], lk: [-46, 0, 0], rl: [-30, 0, 6], rk: [-30, 0, 0] }),
    k(0.68, stand, crouch(24), { hip: [-10, 24, 0], chest: [-30, 36, 0], head: [20, -30, 0], ra: [18, 0, -26], re: [18, 0, 0], la: [-22, 0, -28], le: [52, 0, 0], ll: [46, 0, -4], lk: [-56, 0, 0], rl: [-34, 0, 6] }),
    k(1.15, stand),
  ] },
  hit: { loop: false, priority: "Action2", keys: [
    k(0, stand),
    k(0.07, stand, { y: -0.08, hip: [8, 0, 0], chest: [22, 10, -6], head: [30, -12, 10], la: [24, 0, -40], ra: [24, 0, 40], le: [50, 0, 0], re: [50, 0, 0] }),
    k(0.2, stand, crouch(26), { hip: [6, 0, 0], chest: [10, 6, -4], head: [-10, -6, 4], la: [36, 0, -26], ra: [36, 0, 26], le: [66, 0, 0], re: [66, 0, 0], rl: [-18, 0, 4] }),
    k(0.42, stand, crouch(12), { chest: [-6, 0, 0], head: [-4, 0, 0] }),
    k(0.65, stand),
  ] },
  fall: { loop: false, priority: "Action4", keys: [
    k(0, stand),
    k(0.14, stand, { hip: [8, 0, 0], chest: [20, 12, -8], head: [28, -10, 8], la: [30, 0, -55], ra: [30, 0, 55] }),
    k(0.45, stand, crouch(46), { hip: [-6, 6, 4], chest: [-16, 8, 8], head: [-22, 6, 6], la: [14, 0, -18], ra: [14, 0, 18] }),
    k(0.8, { y: -1.35, hip: [42, 0, 0], chest: [8, 0, 0], head: [-16, 0, 0], la: [60, 0, -60], ra: [60, 0, 60], le: [34, 0, 0], re: [34, 0, 0], ll: [52, 0, -6], lk: [-58, 0, 0], rl: [38, 0, 8], rk: [-40, 0, 0], lf: [0, 0, 0], rf: [0, 0, 0] }),
    k(1.05, { y: -2.05, hip: [90, 0, 0], chest: [2, 0, 0], head: [6, 0, 0], la: [8, 0, -68], ra: [8, 0, 68], le: [14, 0, 0], re: [14, 0, 0], ll: [14, 0, -10], lk: [-20, 0, 0], rl: [4, 0, 12], rk: [-6, 0, 0], lf: [0, 0, 0], rf: [0, 0, 0] }),
    k(1.18, { y: -1.94, hip: [84, 0, 0], chest: [0, 0, 0], head: [-10, 0, 0], la: [14, 0, -62], ra: [14, 0, 62], le: [24, 0, 0], re: [24, 0, 0], ll: [22, 0, -10], lk: [-28, 0, 0], rl: [10, 0, 12], rk: [-12, 0, 0], lf: [0, 0, 0], rf: [0, 0, 0] }),
    k(1.34, { y: -2.05, hip: [90, 0, 0], chest: [0, 0, 0], head: [2, 8, 0], la: [6, 0, -70], ra: [6, 0, 70], le: [12, 0, 0], re: [12, 0, 0], ll: [8, 0, -10], lk: [-10, 0, 0], rl: [2, 0, 12], rk: [-4, 0, 0], lf: [0, 0, 0], rf: [0, 0, 0] }),
  ] },
  point: { loop: false, priority: "Action", keys: [
    k(0, stand),
    k(0.18, stand, crouch(8), { chest: [4, -14, 0], head: [-2, 12, 0], ra: [-18, 0, 14], re: [70, 0, 0] }),
    k(0.4, stand, { chest: [-8, 16, 0], head: [4, -12, 0], ra: [96, 0, 8], re: [0, 0, 0], rh: [6, 0, 0], la: [-8, 0, -14], ll: [18, 0, -3], rl: [-10, 0, 3] }),
    k(0.52, stand, { chest: [-6, 12, 0], head: [3, -9, 0], ra: [88, 0, 8], re: [8, 0, 0], la: [-6, 0, -12], ll: [16, 0, -3], rl: [-9, 0, 3] }),
    k(1.25, stand, { chest: [-6, 12, 0], head: [3, -9, 0], ra: [90, 0, 8], re: [6, 0, 0], la: [-6, 0, -12], ll: [16, 0, -3], rl: [-9, 0, 3] }),
    k(1.65, stand),
  ] },
  bow: { loop: false, priority: "Action", keys: [
    k(0, stand),
    k(0.25, stand, { chest: [6, 0, 0], head: [4, 0, 0], la: [-6, 0, -14], ra: [-6, 0, 14] }),
    k(0.8, stand, { hip: [-18, 0, 0], chest: [-36, 0, 0], head: [-18, 0, 0], ra: [46, 0, -26], re: [84, 0, 0], la: [-28, 0, -22], ll: [18, 0, 0], rl: [18, 0, 0] }),
    k(1.45, stand, { hip: [-19, 0, 0], chest: [-38, 0, 0], head: [-20, 0, 0], ra: [46, 0, -26], re: [86, 0, 0], la: [-30, 0, -22], ll: [19, 0, 0], rl: [19, 0, 0] }),
    k(2.1, stand),
  ] },
};

export const MotionBrief = z.object({
  motion: z.enum(MOTION_NAMES),
  name: z.coerce.string().optional(),
  speed: z.coerce.number().min(0.25).max(3).catch(1),
  intensity: z.coerce.number().min(0.3).max(1.6).catch(1),
  loop: z.boolean().optional().catch(undefined),
});

/** An editable R15 animation spec from the motion library. */
export function designAnimation(input: unknown): AnimationSpec {
  const parsed = MotionBrief.safeParse(input);
  if (!parsed.success) throw new Error("Invalid motion brief:\n" + parsed.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"));
  const { motion, speed, intensity, loop, name } = parsed.data;
  const def = MOTIONS[motion];
  const scale = (v: V): V => v.map((a) => round(Math.max(-180, Math.min(180, a * intensity)))) as V;
  const keyframes = def.keys.map(([time, short]) => {
    const poses: Record<string, Pose> = {};
    for (const [alias, value] of Object.entries(short)) {
      if (alias === "y") continue;
      poses[JOINT[alias as keyof typeof JOINT]] = { rotation: scale(value as V) };
    }
    const y = short.y ?? 0;
    // lying down must reach the floor whatever the intensity
    poses.LowerTorso = { rotation: poses.LowerTorso?.rotation ?? [0, 0, 0], position: [0, round(motion === "fall" ? y : y * intensity), 0] };
    if (motion === "fall") for (const [alias, value] of Object.entries(short)) if (alias !== "y") poses[JOINT[alias as keyof typeof JOINT]]!.rotation = value as V;
    return { time: round(time / speed), poses };
  });
  const title = (name ?? motion).replace(/[^A-Za-z0-9_ -]/g, "").slice(0, 40).trim();
  return { schemaVersion: 1, name: title || motion, rig: "R15", loop: loop ?? def.loop, priority: def.priority, smooth: true, keyframes };
}
