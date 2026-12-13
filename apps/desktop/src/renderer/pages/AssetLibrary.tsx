import { useEffect, useState } from "react";
import { api } from "../api";
import { Button, Empty, Page, Pill, useAsync } from "../ui";

function Thumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { void api.assetThumb(id).then(setSrc); }, [id]);
  return src ? <img src={src} alt="" className="h-36 w-full rounded-t object-cover" /> : <div className="grid h-36 place-items-center rounded-t bg-ink-700 text-ink-400">no preview</div>;
}

export function AssetLibrary() {
  const assets = useAsync(() => api.listAssets(), [], 2000);
  const [q, setQ] = useState("");
  const shown = (assets.data ?? []).filter((a) => `${a.prompt} ${a.provider} ${a.category}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="Asset Library" subtitle="Assets for the active project, with provenance and approval state"
      actions={<input aria-label="Search assets" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search prompt, provider…" className="rounded border border-ink-600 bg-ink-950 px-2.5 py-1.5 outline-none focus:border-gold-500" />}>
      {assets.error && <p className="mb-3 text-bad">{assets.error}</p>}
      {shown.length === 0 ? <Empty>No assets. Generate some in AI Studio.</Empty> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">
          {shown.map((a) => (
            <article key={a.id} className="rounded border border-ink-700 bg-ink-800">
              <Thumb id={a.id} />
              <div className="space-y-1.5 p-3">
                <p className="line-clamp-2">{a.prompt}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Pill tone={a.approval === "approved" ? "ok" : a.approval === "rejected" ? "bad" : "warn"}>{a.approval}</Pill>
                  {a.synthetic && <Pill tone="idle">synthetic</Pill>}
                </div>
                <p className="text-[11px] text-ink-400">{a.provider}/{a.model} · {a.width ? `${a.width}×${a.height} ` : ""}{a.format}{a.geometry ? ` · ${a.geometry.triangles} tris` : ""} · v{a.version}{a.derivedFrom ? " (derived)" : ""} · {a.license.name}</p>
                <div className="flex gap-2 pt-1">
                  <Button onClick={() => void api.setApproval(a.id, "approved").then(assets.reload)}>Approve</Button>
                  <Button kind="danger" onClick={() => void api.setApproval(a.id, "rejected").then(assets.reload)}>Reject</Button>
                </div>
              </div>
            </article>))}
        </div>)}
    </Page>
  );
}
