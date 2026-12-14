import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

type Mesh = { positions: number[]; indices: number[]; truncated: boolean };

/** Orthographic wireframe preview drawn on a canvas; drag to rotate. No textures or lighting. */
export function Wireframe({ mesh }: { mesh: Mesh }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [rot, setRot] = useState({ x: -0.5, y: 0.7 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const norm = useMemo(() => {
    const p = mesh.positions;
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[i + k]!); max[k] = Math.max(max[k]!, p[i + k]!); }
    const c = min.map((m, k) => (m + max[k]!) / 2), r = Math.max(...max.map((m, k) => m - min[k]!)) / 2 || 1;
    return { c, r };
  }, [mesh]);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const g = cv.getContext("2d")!; const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H); g.strokeStyle = "#d4a24c"; g.lineWidth = 0.6; g.globalAlpha = 0.8;
    const cx = Math.cos(rot.x), sx = Math.sin(rot.x), cy = Math.cos(rot.y), sy = Math.sin(rot.y);
    const proj = (i: number): [number, number] => {
      const x = (mesh.positions[i * 3]! - norm.c[0]!) / norm.r, y = (mesh.positions[i * 3 + 1]! - norm.c[1]!) / norm.r, z = (mesh.positions[i * 3 + 2]! - norm.c[2]!) / norm.r;
      const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
      const y2 = y * cx - z1 * sx;
      return [W / 2 + x1 * W * 0.26, H / 2 - y2 * H * 0.26];
    };
    g.beginPath();
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const a = proj(mesh.indices[t]!), b = proj(mesh.indices[t + 1]!), c = proj(mesh.indices[t + 2]!);
      g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.closePath();
    }
    g.stroke();
  }, [mesh, rot, norm]);
  return (
    <canvas ref={ref} width={420} height={320} aria-label="3D wireframe preview" className="cursor-grab rounded border border-ink-700 bg-ink-950"
      onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY })} onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)}
      onMouseMove={(e) => { if (!drag.current) return; const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y; drag.current = { x: e.clientX, y: e.clientY }; setRot((r) => ({ x: r.x + dy * 0.01, y: r.y + dx * 0.01 })); }} />
  );
}

export function Builder3D() {
  const assets = useAsync(() => api.listAssets(), [], 2000);
  const jobs = useAsync(() => api.jobs(), [], 700);
  const dash = useAsync(() => api.dashboard(), [], 5000);
  const mockOnly = !dash.data?.providers.some((p) => p.assetCategories.includes("model3d") && !p.synthetic);
  const blender = useAsync(() => api.blender(), []);
  const models = (assets.data ?? []).filter((a) => a.category === "model3d");
  const [sel, setSel] = useState<string>();
  const [mesh, setMesh] = useState<Mesh>();
  const [prompt, setPrompt] = useState("");
  const [target, setTarget] = useState(5000);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const current = models.find((m) => m.id === sel) ?? models[0];
  useEffect(() => { if (current) void api.modelMesh(current.id).then(setMesh).catch((e: Error) => setErr(e.message)); }, [current?.id]);
  const running = (jobs.data ?? []).filter((j) => j.kind === "model3d" && (j.status === "running" || j.status === "queued"));
  const g = current?.geometry;
  const studs = (m: number) => (m / 0.28).toFixed(1); // 1 stud ≈ 0.28 m (Roblox's documented default scale)

  return (
    <Page title="3D Builder" subtitle="Generate or import GLB models, inspect them, clean up with Blender">
      {mockOnly && <div role="note" className="mb-4 rounded border border-gold-700 bg-gold-500/10 px-4 py-2.5 text-gold-400">Only the <b>mock 3D provider</b> exists: it emits placeholder boxes, not models of your prompt. Add Meshy in Settings for real models. Inspection and Blender cleanup are real.</div>}
      {err && <p className="mb-3 text-bad">{err}</p>}
      <div className="grid grid-cols-[320px_1fr] gap-4">
        <div className="space-y-4">
          <Panel title="Generate">
            <textarea aria-label="3D prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="Wooden crate with gold trim…" className="mb-2 w-full resize-none rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500" />
            <label className="mb-2 block text-ink-300">Target triangles <input type="number" min={12} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="ml-2 w-24 rounded border border-ink-600 bg-ink-950 px-2 py-1" /></label>
            <Button kind="primary" disabled={!prompt.trim() || busy} onClick={() => { setBusy(true); api.generateModel(prompt, target).then(() => setErr(undefined)).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); }}>Generate model</Button>
            {running.length > 0 && <p className="mt-2 text-gold-400">{running.length} job(s) running…</p>}
          </Panel>
          <Panel title={`Models (${models.length})`}>
            {models.length === 0 ? <Empty>No models yet.</Empty> : models.map((m) => (
              <button key={m.id} onClick={() => setSel(m.id)} className={`block w-full border-t border-ink-700 py-2 text-left first:border-0 ${m.id === current?.id ? "text-gold-400" : "hover:text-gold-400"}`}>
                <span className="line-clamp-1">{m.prompt}</span>
                <span className="text-[11px] text-ink-400">v{m.version}{m.derivedFrom ? " · cleaned" : ""} · {m.geometry?.triangles ?? "?"} tris · {m.approval}</span>
              </button>))}
          </Panel>
        </div>
        <div className="space-y-4">
          {!current ? <Panel><Empty>Select or generate a model.</Empty></Panel> : (
            <>
              <Panel title="Preview" right={<span className="flex gap-2">{current.synthetic && <Pill tone="idle">synthetic</Pill>}<Pill tone={current.approval === "approved" ? "ok" : current.approval === "rejected" ? "bad" : "warn"}>{current.approval}</Pill></span>}>
                {mesh ? <Wireframe mesh={mesh} /> : <Empty>Loading mesh…</Empty>}
                {mesh?.truncated && <p className="mt-1 text-ink-400">Preview truncated (large mesh).</p>}
              </Panel>
              <Panel title="Inspection (measured from the file)">
                {g && (
                  <dl className="grid grid-cols-[130px_1fr] gap-y-1">
                    <dt className="text-ink-400">Triangles / vertices</dt><dd>{g.triangles} / {g.vertices}</dd>
                    <dt className="text-ink-400">Meshes / materials</dt><dd>{g.meshes} / {g.materials} ({g.textures} textures)</dd>
                    <dt className="text-ink-400">Size</dt><dd>{g.sizeMeters ? `${g.sizeMeters.map((s) => s.toFixed(2)).join(" × ")} m (≈ ${g.sizeMeters.map((s) => studs(s)).join(" × ")} studs)` : "unknown"}</dd>
                  </dl>)}
                <ul className="mt-2 space-y-1">{g?.issues.length ? g.issues.map((i, k) => <li key={k} className={i.severity === "error" ? "text-bad" : "text-gold-400"}>{i.severity === "error" ? "✗" : "⚠"} {i.message}</li>) : <li className="text-ok">No issues found.</li>}</ul>
              </Panel>
              <Panel title="Actions">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void api.setApproval(current.id, "approved").then(assets.reload)}>Approve</Button>
                  <Button kind="danger" onClick={() => void api.setApproval(current.id, "rejected").then(assets.reload)}>Reject</Button>
                  <Button disabled={!blender.data?.found || busy} title={blender.data?.found ? blender.data.path : "Blender not found"} onClick={() => { setBusy(true); api.cleanupModel(current.id, target).then((a) => { setSel(a.id); void assets.reload(); }).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); }}>
                    Clean up with Blender → {target} tris</Button>
                </div>
                <p className="mt-2 text-ink-400">{blender.data?.found ? `Blender found at ${blender.data.path}. Cleanup saves a new version; the original stays.` : "Blender not found (set OPENFORGE_BLENDER)."}</p>
              </Panel>
            </>)}
        </div>
      </div>
    </Page>
  );
}
