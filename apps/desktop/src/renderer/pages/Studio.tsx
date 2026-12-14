import { useEffect, useState } from "react";
import { api } from "../api";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

const ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4"];

function Thumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { void api.assetThumb(id).then(setSrc); }, [id]);
  return src ? <img src={src} alt="Generated asset" className="max-h-44 rounded border border-ink-700" /> : <div className="h-24 w-24 rounded bg-ink-700" />;
}

export function Studio() {
  const dash = useAsync(() => api.dashboard(), [], 3000);
  const jobs = useAsync(() => (dash.data?.project ? api.jobs() : Promise.resolve([])), [dash.data?.project?.id], 600);
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState("1:1");
  const [size, setSize] = useState(512);
  const [count, setCount] = useState(1);
  const [provider, setProvider] = useState("");
  const [err, setErr] = useState<string>();
  const providers = dash.data?.providers ?? [];
  const imageProviders = providers.filter((p) => p.assetCategories.includes("image"));
  const synthetic = providers.length > 0 && providers.filter((p) => p.assetCategories.includes("image")).every((p) => p.synthetic);

  const submit = () => api.generate(prompt, aspect, size, count, provider || undefined).then(() => { setErr(undefined); void jobs.reload(); }).catch((e: Error) => setErr(e.message));

  return (
    <Page title="AI Studio" subtitle="Image generation through the provider abstraction">
      {synthetic && (
        <div role="note" className="mb-4 rounded border border-gold-700 bg-gold-500/10 px-4 py-2.5 text-gold-400">
          Only the <b>mock provider</b> is registered. It produces synthetic gradient placeholders, not AI images. Add an API provider or ComfyUI in Settings.
        </div>)}
      <div className="grid grid-cols-[360px_1fr] gap-4">
        <Panel title="Request">
          <label className="mb-1 block text-ink-300" htmlFor="prompt">Prompt</label>
          <textarea id="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder="Dark charcoal and gold inventory icon…"
            className="mb-3 w-full resize-none rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500" />
          <div className="mb-3 grid grid-cols-3 gap-2">
            <label className="text-ink-300">Aspect<select value={aspect} onChange={(e) => setAspect(e.target.value)} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{ASPECTS.map((a) => <option key={a}>{a}</option>)}</select></label>
            <label className="text-ink-300">Size<select value={size} onChange={(e) => setSize(Number(e.target.value))} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{[128, 256, 512, 1024].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="text-ink-300">Count<select value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{[1, 2, 4].map((s) => <option key={s}>{s}</option>)}</select></label>
          </div>
          <label className="mb-3 block text-ink-300">Provider<select value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">
            <option value="">Default</option>{imageProviders.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
          <Button kind="primary" disabled={!prompt.trim() || !dash.data?.project} onClick={() => void submit()}>Generate</Button>
          {!dash.data?.project && <p className="mt-2 text-ink-400">Open a project first.</p>}
          {err && <p className="mt-2 text-bad">{err}</p>}
        </Panel>
        <Panel title="Jobs">
          {!jobs.data?.filter((j) => j.kind === "image").length ? <Empty>No jobs yet.</Empty> : jobs.data.filter((j) => j.kind === "image").map((j) => (
            <div key={j.id} className="border-t border-ink-700 py-3 first:border-0 first:pt-0">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="truncate">{j.prompt}</span>
                <span className="flex items-center gap-2">
                  <Pill tone={j.status === "succeeded" ? "ok" : j.status === "failed" ? "bad" : j.status === "cancelled" ? "idle" : "warn"}>{j.status} {j.status === "running" ? `${Math.round(j.progress * 100)}%` : ""}</Pill>
                  {(j.status === "running" || j.status === "queued") && <Button onClick={() => void api.cancelJob(j.id)}>Cancel</Button>}
                </span>
              </div>
              {j.error && <p className="mb-2 text-bad">{j.error}</p>}
              <div className="flex flex-wrap gap-3">{j.assetIds.map((id) => <Thumb key={id} id={id} />)}</div>
            </div>))}
        </Panel>
      </div>
    </Page>
  );
}
