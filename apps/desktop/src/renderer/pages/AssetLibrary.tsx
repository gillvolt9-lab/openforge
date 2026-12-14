import { useEffect, useState } from "react";
import { api } from "../api";
import { Button, Empty, Page, Pill, useAsync } from "../ui";

function Thumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { void api.assetThumb(id).then(setSrc); }, [id]);
  if (src?.startsWith("data:audio")) return <div className="grid h-36 place-items-center rounded-t bg-ink-700 px-2"><audio controls src={src} className="w-full" /></div>;
  return src ? <img src={src} alt="" className="h-36 w-full rounded-t object-contain" style={{ background: "repeating-conic-gradient(#3a3f4b 0% 25%, #2b2f38 0% 50%) 0 0 / 16px 16px" }} /> : <div className="grid h-36 place-items-center rounded-t bg-ink-700 text-ink-400">no preview</div>;
}

const field = "rounded border border-ink-600 bg-ink-950 px-2.5 py-1.5 outline-none focus:border-gold-500";

export function AssetLibrary() {
  const assets = useAsync(() => api.listAssets(), [], 2000);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [approval, setApproval] = useState("all");
  const [msg, setMsg] = useState<string>();
  const all = assets.data ?? [];
  const copies = new Map<string, number>();
  for (const a of all) copies.set(a.sha256, (copies.get(a.sha256) ?? 0) + 1);
  const shown = all.filter((a) =>
    (category === "all" || a.category === category) && (approval === "all" || a.approval === approval) &&
    `${a.prompt} ${a.provider} ${a.category} ${a.tags.join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  const fail = (e: Error) => setMsg(e.message);
  const [busy, setBusy] = useState(false);
  const run = (id: string, op: "cutout" | "split" | "texture") => {
    setBusy(true); setMsg("Working…");
    api.processAsset(id, op).then((made) => { setMsg(`Added ${made.length} new asset${made.length > 1 ? "s" : ""}.`); void assets.reload(); }).catch(fail).finally(() => setBusy(false));
  };
  return (
    <Page title="Asset Library" subtitle="Assets for the active project, with provenance, tags and approval state"
      actions={<>
        <input aria-label="Search assets" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search prompt, tag…" className={field} />
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>{["all", "image", "model3d", "audio"].map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Approval" value={approval} onChange={(e) => setApproval(e.target.value)} className={field}>{["all", "pending", "approved", "rejected"].map((c) => <option key={c}>{c}</option>)}</select>
        <Button onClick={() => void api.importInbox().then((r) => { setMsg(`Blender inbox: imported ${r.imported}, skipped ${r.duplicates} already present.`); void assets.reload(); }).catch(fail)}>Import Blender inbox</Button>
        <Button kind="primary" onClick={() => void api.importAssets().then((r) => { setMsg(`Imported ${r.imported}, skipped ${r.duplicates} duplicate(s).${r.errors.length ? " " + r.errors.join("; ") : ""}`); void assets.reload(); }).catch(fail)}>Import…</Button>
      </>}>
      {assets.error && <p className="mb-3 text-bad">{assets.error}</p>}
      {msg && <p className="mb-3 text-gold-400">{msg}</p>}
      {shown.length === 0 ? <Empty>No matching assets. Generate some in AI Studio or import files.</Empty> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {shown.map((a) => (
            <article key={a.id} className="rounded border border-ink-700 bg-ink-800">
              <Thumb id={a.id} />
              <div className="space-y-1.5 p-3">
                <p className="line-clamp-2">{a.prompt}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Pill tone={a.approval === "approved" ? "ok" : a.approval === "rejected" ? "bad" : "warn"}>{a.approval}</Pill>
                  {a.synthetic && <Pill tone="idle">synthetic</Pill>}
                  {copies.get(a.sha256)! > 1 && <Pill tone="warn">duplicate ×{copies.get(a.sha256)}</Pill>}
                </div>
                <p className="text-[11px] text-ink-400">{a.provider}/{a.model} · {a.width ? `${a.width}×${a.height} ` : ""}{a.format}{a.geometry ? ` · ${a.geometry.triangles} tris` : ""} · v{a.version}{a.derivedFrom ? " (derived)" : ""} · {a.license.name}</p>
                <input aria-label={`Tags for ${a.prompt}`} defaultValue={a.tags.join(", ")} key={a.tags.join()} placeholder="tags, comma separated" className={`${field} w-full text-[12px]`}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  onBlur={(e) => { const next = e.target.value.split(",").map((t) => t.trim()).filter(Boolean); if (next.join() !== a.tags.join()) void api.setTags(a.id, next).then(assets.reload).catch(fail); }} />
                {a.robloxAssetId && <p className="select-all font-mono text-[11px] text-gold-400">rbxassetid://{a.robloxAssetId}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!a.synthetic && !a.robloxAssetId && ["png", "jpg", "jpeg", "glb", "fbx", "mp3", "ogg", "wav"].includes(a.format) && (
                    <Button onClick={() => void api.uploadToRoblox(a.id).then((r) => { if (r) { setMsg(`Uploaded: rbxassetid://${r.robloxAssetId}`); void assets.reload(); } }).catch(fail)}>Upload to Roblox</Button>)}
                  <Button onClick={() => void api.setApproval(a.id, "approved").then(assets.reload)}>Approve</Button>
                  <Button kind="danger" onClick={() => void api.setApproval(a.id, "rejected").then(assets.reload)}>Reject</Button>
                  <Button onClick={() => void api.exportAsset(a.id).then((f) => f && setMsg(`Exported to ${f}`)).catch(fail)}>Export…</Button>
                  {a.format === "png" && <>
                    <Button disabled={busy} title="Make the background transparent" onClick={() => run(a.id, "cutout")}>Cut out</Button>
                    <Button disabled={busy} title="Split a sheet into separate sprites" onClick={() => run(a.id, "split")}>Split</Button>
                    <Button disabled={busy} title="Tiling colour, normal and roughness maps" onClick={() => run(a.id, "texture")}>Texture maps</Button>
                  </>}
                  {a.provider !== "import" && !a.derivedFrom && <Button onClick={() => void api.regenerate(a.id).then(() => setMsg("Variation queued.")).catch(fail)}>Variation</Button>}
                </div>
              </div>
            </article>))}
        </div>)}
    </Page>
  );
}
