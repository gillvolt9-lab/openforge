import { useMemo, useState } from "react";
import { Button, Page, Panel } from "../ui";
import { Wireframe } from "./Builder3D";
import { BuildOutput } from "./BuildOutput";
import { Describe } from "../describe";

type V = [number, number, number];
interface Node { class: string; name: string; position?: V; rotation?: V; size?: V; color?: string; material?: string; shape?: string; transparency?: number; anchored?: boolean; brightness?: number; range?: number; children?: Node[] }
type Path = number[];

const MATERIALS = ["Plastic", "SmoothPlastic", "Wood", "WoodPlanks", "Metal", "DiamondPlate", "Concrete", "Brick", "Cobblestone", "Slate", "Marble", "Granite", "Sand", "Grass", "Glass", "Neon", "Fabric", "Ice"];
const isPart = (n: Node) => ["Part", "WedgePart", "SpawnLocation"].includes(n.class);
const field = "w-full rounded border border-ink-600 bg-ink-950 px-2 py-1 outline-none focus:border-gold-500";

const at = (nodes: Node[], path: Path): Node | undefined => path.reduce<Node | undefined>((n, i, d) => (d === 0 ? nodes[i] : n?.children?.[i]), undefined);
function edit(nodes: Node[], path: Path, fn: (n: Node) => Node | null): Node[] {
  const [head, ...rest] = path;
  return nodes.flatMap((n, i) => {
    if (i !== head) return [n];
    if (rest.length) return [{ ...n, children: edit(n.children ?? [], rest, fn) }];
    const next = fn(n);
    return next ? [next] : [];
  });
}
const unique = (siblings: Node[], base: string) => { let n = base, i = 2; while (siblings.some((s) => s.name === n)) n = `${base} ${i++}`; return n; };
function flatten(nodes: Node[], prefix: Path = []): Array<{ node: Node; path: Path }> {
  return nodes.flatMap((node, i) => [{ node, path: [...prefix, i] }, ...flatten(node.children ?? [], [...prefix, i])]);
}

/** Box outline for every part (orientation applied); shapes are shown as their bounding boxes. */
function mesh(nodes: Node[]) {
  const positions: number[] = [], indices: number[] = [];
  for (const { node } of flatten(nodes)) {
    if (!isPart(node)) continue;
    const [sx, sy, sz] = node.size ?? [4, 1, 2], p = node.position ?? [0, 0, 0];
    const [rx, ry, rz] = (node.rotation ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as V;
    const base = positions.length / 3;
    for (let c = 0; c < 8; c++) {
      let x = (c & 1 ? sx : -sx) / 2, y = (c & 2 ? sy : -sy) / 2, z = (c & 4 ? sz : -sz) / 2;
      [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
      [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
      [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
      positions.push(x + p[0], y + p[1], z + p[2]);
    }
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]] as const) indices.push(base + a, base + b, base + c, base + a, base + c, base + d);
  }
  return { positions, indices, truncated: false };
}

function Vec({ label, value, onChange }: { label: string; value: V; onChange: (v: V) => void }) {
  return <div><span className="text-ink-300">{label}</span><div className="grid grid-cols-3 gap-1">{value.map((v, i) => (
    <input key={i} type="number" step="0.5" aria-label={`${label} ${"xyz"[i]}`} value={v} className={field}
      onChange={(e) => { const next = [...value] as V; next[i] = Number(e.target.value) || 0; onChange(next); }} />))}</div></div>;
}

export function SceneBuilder() {
  const [name, setName] = useState("MyScene");
  const [nodes, setNodes] = useState<Node[]>([{ class: "Part", name: "Floor", position: [0, 0, 0], size: [32, 1, 32], material: "Concrete", color: "#6B6E75" }]);
  const [sel, setSel] = useState<Path>([0]);
  const [clock, setClock] = useState(14);
  const [lighting, setLighting] = useState<object>({});
  const current = at(nodes, sel);
  const spec = { schemaVersion: 1, name, lighting: { ...lighting, clockTime: clock }, nodes };
  const preview = useMemo(() => mesh(nodes), [nodes]);
  const set = (patch: Partial<Node>) => setNodes((n) => edit(n, sel, (x) => ({ ...x, ...patch })));

  // New objects go inside the selected group (or part, for lights); otherwise at the top level.
  const add = (node: Node) => {
    const parentOk = current && (node.class.endsWith("Light") ? isPart(current) : current.class === "Model" || current.class === "Folder");
    if (node.class.endsWith("Light") && !parentOk) return;
    const siblings = parentOk ? current!.children ?? [] : nodes;
    const made = { ...node, name: unique(siblings, node.name) };
    if (parentOk) { setNodes((n) => edit(n, sel, (x) => ({ ...x, children: [...(x.children ?? []), made] }))); setSel([...sel, siblings.length]); }
    else { setNodes([...nodes, made]); setSel([nodes.length]); }
  };

  return (
    <Page title="Scene Builder" subtitle="Objects, groups and lights → one Model in Workspace"
      actions={<input aria-label="Scene name" value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-44`} />}>
      <div className="mb-3"><Describe kind="scene" placeholder="A small stone courtyard with four lamp posts, a fountain and a spawn point" onSpec={(s) => { setName(s.name); setNodes(s.nodes); setSel([0]); setLighting(s.lighting ?? {}); setClock(Math.round(s.lighting?.clockTime ?? 14)); }} /></div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button onClick={() => add({ class: "Part", name: "Block", position: [0, 2, 0], size: [4, 4, 4] })}>+ Block</Button>
        <Button onClick={() => add({ class: "WedgePart", name: "Wedge", position: [0, 2, 0], size: [4, 4, 4] })}>+ Wedge</Button>
        <Button onClick={() => add({ class: "Part", name: "Ball", shape: "Ball", position: [0, 2, 0], size: [4, 4, 4] })}>+ Ball</Button>
        <Button onClick={() => add({ class: "Part", name: "Cylinder", shape: "Cylinder", position: [0, 2, 0], size: [4, 4, 4] })}>+ Cylinder</Button>
        <Button onClick={() => add({ class: "SpawnLocation", name: "Spawn", position: [0, 1, 0], size: [6, 1, 6] })}>+ Spawn</Button>
        <Button onClick={() => add({ class: "Model", name: "Group" })}>+ Group</Button>
        <Button disabled={!current || !isPart(current)} onClick={() => add({ class: "PointLight", name: "Light", range: 16, brightness: 1 })}>+ Light</Button>
      </div>
      <div className="grid grid-cols-[230px_1fr_250px] gap-4">
        <Panel title="Hierarchy">
          {flatten(nodes).map(({ node, path }) => (
            <button key={path.join(".")} onClick={() => setSel(path)} style={{ paddingLeft: (path.length - 1) * 14 }}
              className={`block w-full py-1 text-left ${path.join() === sel.join() ? "text-gold-400" : "hover:text-gold-400"}`}>{node.name} <span className="text-[11px] text-ink-400">{node.class}</span></button>))}
        </Panel>
        <Panel title="Preview (drag to rotate)">
          <Wireframe mesh={preview} />
          <label className="mt-3 block text-ink-300">Time of day {clock}:00<input type="range" min={0} max={23} value={clock} onChange={(e) => setClock(Number(e.target.value))} className="w-full" /></label>
        </Panel>
        <Panel title="Properties">
          {!current ? <p className="text-ink-400">Select an object.</p> : (
            <div className="space-y-2">
              <label className="block text-ink-300">Name<input value={current.name} onChange={(e) => set({ name: e.target.value })} className={field} /></label>
              {isPart(current) && <>
                <Vec label="Position" value={current.position ?? [0, 0, 0]} onChange={(position) => set({ position })} />
                <Vec label="Rotation" value={current.rotation ?? [0, 0, 0]} onChange={(rotation) => set({ rotation })} />
                <Vec label="Size" value={current.size ?? [4, 1, 2]} onChange={(size) => set({ size })} />
                <label className="block text-ink-300">Material<select value={current.material ?? "Plastic"} onChange={(e) => set({ material: e.target.value })} className={field}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></label>
                <label className="block text-ink-300">Transparency<input type="number" min={0} max={1} step={0.1} value={current.transparency ?? 0} onChange={(e) => set({ transparency: Number(e.target.value) })} className={field} /></label>
                <label className="flex items-center gap-2 text-ink-300"><input type="checkbox" checked={current.anchored ?? true} onChange={(e) => set({ anchored: e.target.checked })} />Anchored</label>
              </>}
              {current.class.endsWith("Light") && <>
                <label className="block text-ink-300">Range<input type="number" value={current.range ?? 16} onChange={(e) => set({ range: Number(e.target.value) })} className={field} /></label>
                <label className="block text-ink-300">Brightness<input type="number" step={0.5} value={current.brightness ?? 1} onChange={(e) => set({ brightness: Number(e.target.value) })} className={field} /></label>
              </>}
              {(isPart(current) || current.class.endsWith("Light")) && <label className="block text-ink-300">Colour<input type="color" value={current.color ?? "#a3a2a5"} onChange={(e) => set({ color: e.target.value })} className="block h-8 w-full" /></label>}
              <div className="flex gap-2 pt-1">
                <Button onClick={() => { const siblings = sel.length === 1 ? nodes : at(nodes, sel.slice(0, -1))!.children!; const copy = { ...structuredClone(current), name: unique(siblings, current.name) }; if (sel.length === 1) setNodes([...nodes, copy]); else setNodes((n) => edit(n, sel.slice(0, -1), (p) => ({ ...p, children: [...p.children!, copy] }))); }}>Duplicate</Button>
                <Button kind="danger" onClick={() => { setNodes((n) => edit(n, sel, () => null)); setSel([]); }}>Delete</Button>
              </div>
            </div>)}
        </Panel>
      </div>
      <div className="mt-4"><BuildOutput kind="scene" name={name} spec={spec} note="Run in Studio. It builds one Model named after the scene and only ever replaces a model OpenForge made." /></div>
    </Page>
  );
}
