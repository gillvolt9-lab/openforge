import { useEffect, useMemo, useRef, useState } from "react";
import { bake, designAnimation, MOTION_NAMES } from "@openforge/ui-builder";
import { Button, Page, Panel } from "../ui";
import { BuildOutput } from "./BuildOutput";
import { Describe } from "../describe";

type V = [number, number, number];
type Frame = { time: number; poses: Record<string, { rotation?: V; position?: V }> };

// [parent, joint offset from parent, bone end offset] — approximate proportions for preview only.
const RIG: Record<"R15" | "R6", Record<string, [string, V, V]>> = {
  R15: {
    LowerTorso: ["", [0, 0, 0], [0, 0.4, 0]], UpperTorso: ["LowerTorso", [0, 0.4, 0], [0, 1.2, 0]], Head: ["UpperTorso", [0, 1.2, 0], [0, 0.8, 0]],
    LeftUpperArm: ["UpperTorso", [-0.9, 1.1, 0], [0, -0.9, 0]], LeftLowerArm: ["LeftUpperArm", [0, -0.9, 0], [0, -0.8, 0]], LeftHand: ["LeftLowerArm", [0, -0.8, 0], [0, -0.3, 0]],
    RightUpperArm: ["UpperTorso", [0.9, 1.1, 0], [0, -0.9, 0]], RightLowerArm: ["RightUpperArm", [0, -0.9, 0], [0, -0.8, 0]], RightHand: ["RightLowerArm", [0, -0.8, 0], [0, -0.3, 0]],
    LeftUpperLeg: ["LowerTorso", [-0.4, 0, 0], [0, -1, 0]], LeftLowerLeg: ["LeftUpperLeg", [0, -1, 0], [0, -0.9, 0]], LeftFoot: ["LeftLowerLeg", [0, -0.9, 0], [0, -0.2, 0.4]],
    RightUpperLeg: ["LowerTorso", [0.4, 0, 0], [0, -1, 0]], RightLowerLeg: ["RightUpperLeg", [0, -1, 0], [0, -0.9, 0]], RightFoot: ["RightLowerLeg", [0, -0.9, 0], [0, -0.2, 0.4]],
  },
  R6: {
    Torso: ["", [0, 0, 0], [0, 1.6, 0]], Head: ["Torso", [0, 1.6, 0], [0, 0.8, 0]],
    "Left Arm": ["Torso", [-0.9, 1.5, 0], [0, -1.8, 0]], "Right Arm": ["Torso", [0.9, 1.5, 0], [0, -1.8, 0]],
    "Left Leg": ["Torso", [-0.4, 0, 0], [0, -2, 0]], "Right Leg": ["Torso", [0.4, 0, 0], [0, -2, 0]],
  },
};

type M = number[]; // 3x3 row-major
const mul = (a: M, b: M): M => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
const apply = (m: M, v: V): V => [m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2], m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2], m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function euler([x, y, z]: V): M { // matches CFrame.Angles (X, then Y, then Z)
  const [a, b, c] = [x, y, z].map((d) => (d * Math.PI) / 180) as V;
  const rx = [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
  const ry = [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)];
  const rz = [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1];
  return mul(mul(rx, ry), rz);
}

/** Linear interpolation between keyframes, for the preview only. */
function sample(frames: Frame[], t: number, part: string, kind: "rotation" | "position" = "rotation"): V {
  const keyed = frames.filter((f) => f.poses[part]);
  if (!keyed.length) return [0, 0, 0];
  const next = keyed.findIndex((f) => f.time >= t);
  const of = (f: Frame): V => f.poses[part]![kind] ?? [0, 0, 0];
  if (next === 0) return of(keyed[0]!);
  if (next < 0) return of(keyed.at(-1)!);
  const a = keyed[next - 1]!, b = keyed[next]!, k = (t - a.time) / (b.time - a.time);
  return of(a).map((v, i) => v + (of(b)[i]! - v) * k) as V;
}

function Figure({ rig, frames, t, selected }: { rig: "R15" | "R6"; frames: Frame[]; t: number; selected: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d"); if (!g) return;
    g.clearRect(0, 0, 360, 360);
    const world = new Map<string, { m: M; origin: V }>();
    const solve = (name: string): { m: M; origin: V } => {
      const known = world.get(name); if (known) return known;
      const [parent, offset] = RIG[rig][name]!;
      const p = parent ? solve(parent) : { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], origin: [0, 0, 0] as V };
      const node = { m: mul(p.m, euler(sample(frames, t, name))), origin: add(add(p.origin, apply(p.m, offset)), apply(p.m, sample(frames, t, name, "position"))) };
      world.set(name, node); return node;
    };
    const screen = (v: V) => [180 + (v[0] + v[2] * 0.35) * 55, 200 - v[1] * 55 + v[2] * 8] as const;
    for (const [name, [, , end]] of Object.entries(RIG[rig])) {
      const n = solve(name), a = screen(n.origin), b = screen(add(n.origin, apply(n.m, end)));
      g.strokeStyle = name === selected ? "#e3b866" : "#8a8f99"; g.lineWidth = name === selected ? 7 : 5; g.lineCap = "round";
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      // thin connector from the parent joint, so limbs do not appear to float
      const parent = RIG[rig][name]![0];
      if (parent) { const j = screen(solve(parent).origin); g.lineWidth = 2; g.beginPath(); g.moveTo(j[0], j[1]); g.lineTo(a[0], a[1]); g.stroke(); }
    }
  }, [rig, frames, t, selected]);
  return <canvas ref={ref} width={360} height={360} aria-label="Pose preview" className="rounded border border-ink-700 bg-ink-950" />;
}

const field = "rounded border border-ink-600 bg-ink-950 px-2 py-1 outline-none focus:border-gold-500";

export function AnimationBuilder() {
  const [name, setName] = useState("Wave");
  const [rig, setRig] = useState<"R15" | "R6">("R15");
  const [loop, setLoop] = useState(true);
  const [frames, setFrames] = useState<Frame[]>([{ time: 0, poses: { RightUpperArm: { rotation: [0, 0, 0] } } }, { time: 0.5, poses: { RightUpperArm: { rotation: [0, 0, 150] } } }]);
  const [index, setIndex] = useState(1);
  const [part, setPart] = useState("RightUpperArm");
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0.5);
  const [smooth, setSmooth] = useState(true);
  const load = (s: any) => { setName(s.name); setRig(s.rig); setLoop(s.loop ?? true); setSmooth(s.smooth ?? true); setFrames(s.keyframes); setIndex(0); setT(0); setPlaying(false); setPart(Object.keys(s.keyframes[0]?.poses ?? {})[0] ?? Object.keys(RIG[s.rig as "R15" | "R6"])[0]!); };
  const [motion, setMotion] = useState("");
  const [upper, setUpper] = useState("");
  const [mirrored, setMirrored] = useState(false);
  const pick = (m: string, u: string, mirror: boolean) => { setMotion(m); setUpper(u); setMirrored(mirror); if (m) load(designAnimation({ motion: m, with: u || undefined, mirror })); };
  // what Studio will receive, so the preview moves the same way
  const shownFrames = useMemo(() => (smooth ? (bake({ keyframes: frames, loop }) as Frame[]) : frames), [frames, loop, smooth]);
  const duration = frames.at(-1)!.time;
  useEffect(() => {
    if (!playing || duration <= 0) return;
    const start = performance.now(); let raf = 0;
    const tick = (now: number) => { const s = (now - start) / 1000; setT(loop ? s % duration : Math.min(s, duration)); if (loop || s < duration) raf = requestAnimationFrame(tick); else setPlaying(false); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration, loop]);

  const frame = frames[index] ?? frames[0]!;
  const rotation = frame.poses[part]?.rotation ?? [0, 0, 0];
  const select = (i: number) => { setIndex(i); setT(frames[i]!.time); setPlaying(false); };
  const setRotation = (axis: number, value: number) => {
    const next = [...rotation] as V; next[axis] = value;
    setFrames(frames.map((f, i) => (i === index ? { ...f, poses: { ...f.poses, [part]: { ...f.poses[part], rotation: next } } } : f)));
    setT(frame.time); setPlaying(false);
  };
  const spec = { schemaVersion: 1, name, rig, loop, priority: "Action", smooth, keyframes: frames };

  return (
    <Page title="Animation Builder" subtitle="Keyframes → a Roblox KeyframeSequence"
      actions={<>
        <input aria-label="Animation name" value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-40`} />
        <select aria-label="Rig" value={rig} className={field} onChange={(e) => { const r = e.target.value as "R15" | "R6"; setRig(r); setPart(Object.keys(RIG[r])[0]!); setFrames([{ time: 0, poses: {} }]); setIndex(0); setT(0); }}><option>R15</option><option>R6</option></select>
        <label className="flex items-center gap-1 text-ink-300"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />loop</label>
        <label className="flex items-center gap-1 text-ink-300" title="Smooth curves and follow-through between your key poses"><input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} />smooth</label>
        <select aria-label="Motion library" value={motion} className={field} onChange={(e) => pick(e.target.value, upper, mirrored)}><option value="">Motion library…</option>{MOTION_NAMES.map((m) => <option key={m}>{m}</option>)}</select>
        <select aria-label="Upper body motion" title="Play a second motion on the upper body" value={upper} disabled={!motion} className={field} onChange={(e) => pick(motion, e.target.value, mirrored)}><option value="">+ upper body…</option>{MOTION_NAMES.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="flex items-center gap-1 text-ink-300"><input type="checkbox" disabled={!motion} checked={mirrored} onChange={(e) => pick(motion, upper, e.target.checked)} />mirror</label>
      </>}>
      <div className="mb-3"><Describe kind="animation" placeholder="A cheerful wave with the right arm, looping" onSpec={load} /></div>
      <div className="grid grid-cols-[220px_1fr_280px] gap-4">
        <Panel title="Keyframes">
          {frames.map((f, i) => (
            <button key={f.time} onClick={() => select(i)} className={`block w-full py-1 text-left ${i === index ? "text-gold-400" : "hover:text-gold-400"}`}>{f.time.toFixed(2)} s <span className="text-[11px] text-ink-400">{Object.keys(f.poses).length} posed</span></button>))}
          <div className="mt-2 flex gap-2">
            <Button onClick={() => { const time = Math.round((duration + 0.25) * 100) / 100; setFrames([...frames, { time, poses: structuredClone(frame.poses) }]); setIndex(frames.length); setT(time); }}>+ Add</Button>
            <Button kind="danger" disabled={frames.length === 1} onClick={() => { setFrames(frames.filter((_, i) => i !== index)); setIndex(0); setT(0); }}>Remove</Button>
          </div>
        </Panel>
        <Panel title={`Preview · ${t.toFixed(2)} s (approximate)`}>
          <Figure rig={rig} frames={shownFrames} t={t} selected={part} />
          <div className="mt-2 flex items-center gap-2">
            <Button onClick={() => setPlaying(!playing)}>{playing ? "Stop" : "Play"}</Button>
            <input aria-label="Scrub" type="range" min={0} max={duration || 1} step={0.01} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} className="flex-1" />
          </div>
        </Panel>
        <Panel title="Pose">
          <label className="block text-ink-300">Body part<select value={part} onChange={(e) => setPart(e.target.value)} className={`${field} w-full`}>{Object.keys(RIG[rig]).map((p) => <option key={p}>{p}</option>)}</select></label>
          {["X", "Y", "Z"].map((axis, i) => (
            <label key={axis} className="mt-2 block text-ink-300">Rotate {axis}: {Math.round(rotation[i]!)}°
              <input type="range" min={-180} max={180} value={rotation[i]} onChange={(e) => setRotation(i, Number(e.target.value))} className="w-full" /></label>))}
        </Panel>
      </div>
      <div className="mt-4"><BuildOutput kind="animation" name={name} spec={spec} note="Run in Studio to create the KeyframeSequence in ServerStorage/OpenForgeAnimations, then publish it from the Animation Editor to get an animation id." /></div>
    </Page>
  );
}
