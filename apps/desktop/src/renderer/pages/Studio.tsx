import { useEffect, useState } from "react";
import { api } from "../api";
import { IMAGE_PRESETS, type ImagePreset } from "@openforge/shared-types";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

const ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4"];

function Thumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { void api.assetThumb(id).then(setSrc); }, [id]);
  if (src?.startsWith("data:audio")) return <audio controls src={src} />;
  return src ? <img src={src} alt="Generated asset" className="max-h-44 rounded border border-ink-700" /> : <div className="h-24 w-24 rounded bg-ink-700" />;
}

export function Studio() {
  const dash = useAsync(() => api.dashboard(), [], 3000);
  const jobs = useAsync(() => (dash.data?.project ? api.jobs() : Promise.resolve([])), [dash.data?.project?.id], 600);
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState("1:1");
  const [size, setSize] = useState(768);
  const [preset, setPreset] = useState<ImagePreset>("quality");
  const [count, setCount] = useState(1);
  const [provider, setProvider] = useState("");
  const [mode, setMode] = useState<"image" | "sfx" | "music">("image");
  const [seconds, setSeconds] = useState("");
  const [enhancing, setEnhancing] = useState(false);
  const [err, setErr] = useState<string>();
  const providers = dash.data?.providers ?? [];
  const imageProviders = providers.filter((p) => p.assetCategories.includes("image"));
  const synthetic = providers.length > 0 && providers.filter((p) => p.assetCategories.includes("image")).every((p) => p.synthetic);

  const hasAudio = providers.some((p) => p.assetCategories.includes("audio"));
  const enhance = () => { setEnhancing(true); api.enhancePrompt(prompt).then((p) => { setPrompt(p); setErr(undefined); }).catch((e: Error) => setErr(e.message)).finally(() => setEnhancing(false)); };
  const submit = () => (mode === "image" ? api.generate(prompt, aspect, size, count, provider || undefined, preset) : api.generateAudio(prompt, mode, seconds ? Number(seconds) : null)).then(() => { setErr(undefined); void jobs.reload(); }).catch((e: Error) => setErr(e.message));

  return (
    <Page title="AI Studio" subtitle="Images, sound effects and music from your own providers">
      {synthetic && (
        <div role="note" className="mb-4 rounded border border-gold-700 bg-gold-500/10 px-4 py-2.5 text-gold-400">
          Only the <b>mock provider</b> is registered. It produces synthetic gradient placeholders, not AI images. Add an API provider or ComfyUI in Settings.
        </div>)}
      <div className="grid grid-cols-[360px_1fr] gap-4">
        <Panel title="Request">
          <div className="mb-3 flex gap-1" role="tablist">
            {([["image", "Image"], ["sfx", "Sound effect"], ["music", "Music"]] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`rounded border px-3 py-1 ${mode === id ? "border-gold-500 text-gold-400" : "border-ink-600 text-ink-300"}`}>{label}</button>))}
          </div>
          <label className="mb-1 block text-ink-300" htmlFor="prompt">Prompt</label>
          <textarea id="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder="Dark charcoal and gold inventory icon…"
            className="mb-3 w-full resize-none rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500" />
          {mode === "image" ? (<>
          <div className="mb-3"><Button disabled={enhancing || !prompt.trim()} title="Let a text model expand your prompt" onClick={enhance}>{enhancing ? "Enhancing…" : "Enhance prompt"}</Button></div>
          <label className="mb-3 block text-ink-300">Kind of art<select aria-label="Kind of art" value={preset} onChange={(e) => setPreset(e.target.value as ImagePreset)} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">
            {Object.entries(IMAGE_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select></label>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <label className="text-ink-300">Aspect<select value={aspect} onChange={(e) => setAspect(e.target.value)} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{ASPECTS.map((a) => <option key={a}>{a}</option>)}</select></label>
            <label className="text-ink-300">Size<select value={size} onChange={(e) => setSize(Number(e.target.value))} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{[256, 512, 768, 1024].map((s) => <option key={s} value={s}>{s === 1024 ? "1024 (slow locally)" : s}</option>)}</select></label>
            <label className="text-ink-300">Count<select value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">{[1, 2, 4].map((s) => <option key={s}>{s}</option>)}</select></label>
          </div>
          <label className="mb-3 block text-ink-300">Provider<select value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 w-full rounded border border-ink-600 bg-ink-700 p-1.5 text-ink-100">
            <option value="">Default</option>{imageProviders.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
          </>) : hasAudio ? (
            <label className="mb-3 block text-ink-300">Length in seconds (blank = automatic{mode === "sfx" ? ", up to 30" : ""})<input aria-label="Audio length" value={seconds} onChange={(e) => setSeconds(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className="mt-1 w-full rounded border border-ink-600 bg-ink-950 p-1.5 text-ink-100" /></label>
          ) : <p className="mb-3 text-ink-400">Add ElevenLabs in Settings to make sound effects and music.</p>}
          <Button kind="primary" disabled={!prompt.trim() || !dash.data?.project || (mode !== "image" && !hasAudio)} onClick={() => void submit()}>Generate</Button>
          {!dash.data?.project && <p className="mt-2 text-ink-400">Open a project first.</p>}
          {err && <p className="mt-2 text-bad">{err}</p>}
        </Panel>
        <Panel title="Jobs">
          {!jobs.data?.filter((j) => j.kind !== "model3d").length ? <Empty>No jobs yet.</Empty> : jobs.data.filter((j) => j.kind !== "model3d").map((j) => (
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
