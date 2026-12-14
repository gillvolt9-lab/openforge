import { useEffect, useState } from "react";
import { api } from "./api";
import type { ConnectionView, PresetView, ProviderConfigView, ProviderSettings } from "../shared/api";
import { Button, Empty, Panel, Pill, useAsync } from "./ui";

const input = "w-full rounded border border-ink-600 bg-ink-950 px-2 py-1.5 text-ink-100 outline-none focus:border-gold-500";
type Result = { ok: boolean; message: string };

function Field({ label, value, onChange, ...rest }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; list?: string }) {
  return <label className="block text-ink-300">{label}<input {...rest} value={value} onChange={(e) => onChange(e.target.value)} className={input} /></label>;
}

interface RowProps {
  c: ConnectionView; preset: PresetView; data: ProviderSettings;
  onChange: (patch: Partial<ConnectionView>) => void; onRemove: () => void;
  /** Saves the form, then runs the action against the saved connection. */
  withSaved: (fn: () => Promise<unknown>) => void;
  result?: Result; setResult: (r: Result) => void;
}

function ConnectionRow({ c, preset, data, onChange, onRemove, withSaved, result, setResult }: RowProps) {
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const stored = !!data.keyPresent[c.id];
  const list = `models-${c.id}`;
  const loadModels = () => withSaved(() => api.listModels(c.id).then((m) => { setModels(m); setResult({ ok: true, message: `${m.length} models listed; type in a model field to search.` }); }));
  return (
    <div className="border-t border-ink-700 py-3 first:border-0 first:pt-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-medium">{preset.label} <span className="text-[11px] text-ink-400">{c.id}</span></h3>
        <span className="flex items-center gap-2">
          {(preset.needsKey || c.preset === "custom") && <Pill tone={stored ? "ok" : "idle"}>{stored ? "key stored" : "no key"}</Pill>}
          {!preset.media && <Button onClick={loadModels}>List models</Button>}
          <Button onClick={() => withSaved(() => api.testProvider(c.id).then(setResult))}>Test</Button>
          <Button kind="danger" onClick={onRemove}>Remove</Button>
        </span>
      </div>
      <datalist id={list}>{models.map((m) => <option key={m} value={m} />)}</datalist>
      <div className="grid grid-cols-2 gap-2">
        <Field label={c.preset === "custom" ? "Base URL (e.g. https://api.groq.com/openai/v1)" : "Base URL (optional override)"} value={c.baseUrl ?? ""} placeholder={preset.baseUrl} onChange={(baseUrl) => onChange({ baseUrl })} />
        {!preset.media && <Field label="Text model" value={c.textModel ?? ""} placeholder={preset.defaultTextModel ?? "model id"} list={list} onChange={(textModel) => onChange({ textModel })} />}
        {preset.image && <>
          <Field label="Image model (optional)" value={c.imageModel ?? ""} placeholder={preset.imageModelHint ?? "model id"} list={list} onChange={(imageModel) => onChange({ imageModel })} />
          <Field label="Price per image, USD (yours; for spend limits)" value={c.pricePerImageUsd?.toString() ?? ""} onChange={(v) => onChange({ pricePerImageUsd: v === "" || Number.isNaN(Number(v)) ? undefined : Number(v) })} />
        </>}
      </div>
      {data.canStoreKeys ? (preset.needsKey || c.preset === "custom") && (
        <div className="mt-2 flex gap-2">
          <input aria-label={`${preset.label} API key`} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={stored ? "Paste a new key to replace the stored one" : "Paste API key"} className={input} />
          <Button disabled={!key.trim()} onClick={() => withSaved(() => api.setApiKey(c.id, key).then(() => { setKey(""); setResult({ ok: true, message: "Key stored in the Keychain." }); }))}>Store key</Button>
          {stored && <Button kind="danger" onClick={() => withSaved(() => api.deleteApiKey(c.id))}>Delete key</Button>}
        </div>
      ) : <p className="mt-2 text-ink-400">Set <code className="font-mono">OPENFORGE_KEY_{c.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}</code> in the environment.</p>}
      {result && <p role="status" className={`mt-2 ${result.ok ? "text-ok" : "text-bad"}`}>{result.message}</p>}
    </div>
  );
}

/** Drop empty strings so the saved file only holds what was filled in. */
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])) as T;

function RobloxUpload({ value, stored, canStore, onChange, withSaved, result, setResult }: {
  value: ProviderConfigView["roblox"]; stored: boolean; canStore: boolean; onChange: (v: ProviderConfigView["roblox"]) => void;
  withSaved: (fn: () => Promise<unknown>) => void; result?: Result; setResult: (r: Result) => void;
}) {
  const [key, setKey] = useState("");
  return (
    <Panel title="Upload to Roblox" right={<Pill tone={stored ? "ok" : "idle"}>{stored ? "key stored" : "no key"}</Pill>}>
      <p className="mb-2 text-ink-400">Adds an <b>Upload to Roblox</b> button to the Asset Library. Create an Open Cloud API key with asset read and write access in the Creator Dashboard. Every upload asks you first.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Your Roblox user id" value={value?.userId ?? ""} onChange={(userId) => onChange({ ...value, userId: userId.replace(/\D/g, "") })} />
        <Field label="Or a group id (used instead)" value={value?.groupId ?? ""} onChange={(groupId) => onChange({ ...value, groupId: groupId.replace(/\D/g, "") })} />
      </div>
      {canStore ? (
        <div className="mt-2 flex gap-2">
          <input aria-label="Roblox Open Cloud API key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={stored ? "Paste a new key to replace the stored one" : "Paste Open Cloud API key"} className={input} />
          <Button disabled={!key.trim() || !(value?.userId || value?.groupId)} onClick={() => withSaved(() => api.setApiKey("roblox", key).then(() => { setKey(""); setResult({ ok: true, message: "Key stored in the Keychain." }); }))}>Store key</Button>
          {stored && <Button kind="danger" onClick={() => withSaved(() => api.deleteApiKey("roblox"))}>Delete key</Button>}
        </div>
      ) : <p className="mt-2 text-ink-400">Set <code className="font-mono">OPENFORGE_KEY_ROBLOX</code> in the environment.</p>}
      {result && <p role="status" className={`mt-2 ${result.ok ? "text-ok" : "text-bad"}`}>{result.message}</p>}
    </Panel>
  );
}

export function Providers() {
  const s = useAsync(() => api.providerSettings(), []);
  const [cfg, setCfg] = useState<ProviderConfigView>();
  const [add, setAdd] = useState("openrouter");
  const [limit, setLimit] = useState("");
  const [msg, setMsg] = useState<string>();
  const [results, setResults] = useState<Record<string, Result>>({});
  useEffect(() => {
    const c = s.data?.config; if (!c) return;
    setCfg(c); setLimit(c.spendLimitUsdPerDay?.toString() ?? "");
  }, [s.data]);
  const d = s.data;
  if (!d || !cfg) return <Panel title="Providers"><Empty>{s.error ?? "Loading…"}</Empty></Panel>;

  const config = (): ProviderConfigView => clean({
    connections: cfg.connections.map(clean),
    comfyui: cfg.comfyui ? clean(cfg.comfyui) : undefined,
    defaultImage: cfg.defaultImage, defaultText: cfg.defaultText,
    roblox: cfg.roblox && (cfg.roblox.userId || cfg.roblox.groupId) ? clean(cfg.roblox) : undefined,
    spendLimitUsdPerDay: limit ? Number(limit) : undefined,
  });
  const save = () => api.saveProviderSettings(config()).then(() => { setMsg("Saved."); return s.reload(); }).catch((e: Error) => setMsg(e.message));
  const withSaved = (id: string) => (fn: () => Promise<unknown>) => {
    api.saveProviderSettings(config()).then(fn).then(() => s.reload()).catch((e: Error) => setResults((r) => ({ ...r, [id]: { ok: false, message: e.message } })));
  };
  const addConnection = () => {
    let id = add;
    for (let n = 2; cfg.connections.some((c) => c.id === id); n++) id = `${add}-${n}`;
    setCfg({ ...cfg, connections: [...cfg.connections, { id, preset: add }] });
  };
  const comfy = cfg.comfyui;
  const setComfy = (patch: Partial<NonNullable<ProviderConfigView["comfyui"]>>) => setCfg({ ...cfg, comfyui: { baseUrl: "http://127.0.0.1:8188", ...comfy, ...patch } });
  const select = "rounded border border-ink-600 bg-ink-700 px-2 py-1.5 text-ink-100";
  const textChoices = cfg.connections.filter((c) => c.textModel || d.presets.find((p) => p.id === c.preset)?.defaultTextModel);
  const roblox = cfg.roblox;
  const imageChoices = [...cfg.connections.filter((c) => c.imageModel).map((c) => c.id), ...(comfy ? ["comfyui"] : [])];

  return (
    <div className="space-y-4">
      <Panel title="API providers" right={<Button kind="primary" onClick={() => void save()}>Save</Button>}>
        {msg && <p role="status" className="mb-3 text-gold-400">{msg}</p>}
        {d.warnings.map((w) => <p key={w} className="mb-1 text-bad">{w}</p>)}
        {!cfg.connections.length && <Empty>No API providers yet. Add one below.</Empty>}
        {cfg.connections.map((c, i) => (
          <ConnectionRow key={c.id} c={c} data={d} preset={d.presets.find((p) => p.id === c.preset)!} withSaved={withSaved(c.id)}
            result={results[c.id]} setResult={(r) => setResults((all) => ({ ...all, [c.id]: r }))}
            onChange={(patch) => setCfg({ ...cfg, connections: cfg.connections.map((x, j) => (j === i ? { ...x, ...patch } : x)) })}
            onRemove={() => setCfg({ ...cfg, connections: cfg.connections.filter((_, j) => j !== i), defaultImage: cfg.defaultImage === c.id ? undefined : cfg.defaultImage, defaultText: cfg.defaultText === c.id ? undefined : cfg.defaultText })} />))}
        <div className="mt-3 flex gap-2 border-t border-ink-700 pt-3">
          <select aria-label="Provider to add" value={add} onChange={(e) => setAdd(e.target.value)} className={select}>{d.presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          <Button onClick={addConnection}>Add provider</Button>
        </div>
        <p className="mt-2 text-ink-400">Keys go to <b>{d.credentialStore}</b>, never to files, logs or agents. Removing a provider takes effect on Save; delete its key first if you no longer want it stored.</p>
      </Panel>
      <Panel title="Local images (ComfyUI)" right={<Button kind="primary" onClick={() => void save()}>Save</Button>}>
        {!comfy ? (
          <div className="flex items-center gap-3">
            <p className="text-ink-300">{d.detectedComfyDir ? `ComfyUI found in ${d.detectedComfyDir}.` : "Runs image models on this computer, with no API key."}</p>
            <Button onClick={() => setComfy(d.detectedComfyDir ? { installDir: d.detectedComfyDir } : {})}>{d.detectedComfyDir ? "Use it" : "Set up"}</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Install folder (started automatically when needed)" value={comfy.installDir ?? ""} placeholder={d.detectedComfyDir ?? "/path/to/ComfyUI"} onChange={(installDir) => setComfy({ installDir })} />
            <Field label="Server URL (this computer only)" value={comfy.baseUrl} onChange={(baseUrl) => setComfy({ baseUrl })} />
            <Field label="Checkpoint file (blank = first installed)" value={comfy.checkpoint ?? ""} onChange={(checkpoint) => setComfy({ checkpoint })} />
            <Field label="Custom workflow file (optional, API format)" value={comfy.workflowFile ?? ""} onChange={(workflowFile) => setComfy({ workflowFile })} />
            <div className="col-span-2 flex items-center gap-2">
              <Button onClick={() => withSaved("comfyui")(() => api.testProvider("comfyui").then((r) => setResults((all) => ({ ...all, comfyui: r }))))}>Start and test</Button>
              <Button kind="danger" onClick={() => setCfg({ ...cfg, comfyui: undefined, defaultImage: cfg.defaultImage === "comfyui" ? undefined : cfg.defaultImage })}>Remove</Button>
              {results.comfyui && <span role="status" className={results.comfyui.ok ? "text-ok" : "text-bad"}>{results.comfyui.message}</span>}
            </div>
          </div>
        )}
      </Panel>
      <RobloxUpload value={roblox} stored={!!d.keyPresent.roblox} canStore={d.canStoreKeys} onChange={(r) => setCfg({ ...cfg, roblox: r })}
        withSaved={withSaved("roblox")} result={results.roblox} setResult={(r) => setResults((all) => ({ ...all, roblox: r }))} />
      <Panel title="Defaults and spending" right={<Button kind="primary" onClick={() => void save()}>Save</Button>}>
        <div className="grid grid-cols-3 gap-4">
          <label className="block text-ink-300">Text model<select value={cfg.defaultText ?? ""} onChange={(e) => setCfg({ ...cfg, defaultText: e.target.value || undefined })} className={`${select} mt-1 w-full`}>
            <option value="">First configured</option>{textChoices.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
          <label className="block text-ink-300">Image provider<select value={cfg.defaultImage ?? ""} onChange={(e) => setCfg({ ...cfg, defaultImage: e.target.value || undefined })} className={`${select} mt-1 w-full`}>
            <option value="">Automatic</option>{imageChoices.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
          <Field label="Daily limit, USD (needs a price per image)" value={limit} onChange={setLimit} />
        </div>
        <p className="mt-2 text-ink-400">Estimated image spend today: ${d.usageTodayUsd.toFixed(2)}. Text requests are not counted; check your provider’s billing.</p>
      </Panel>
    </div>
  );
}
