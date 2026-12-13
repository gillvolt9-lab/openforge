import { useEffect, useState } from "react";
import { api } from "../api";
import type { ProviderSettings } from "../../shared/api";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

const input = "w-full rounded border border-ink-600 bg-ink-950 px-2 py-1.5 outline-none focus:border-gold-500";

function Providers() {
  const s = useAsync(() => api.providerSettings(), []);
  const [model, setModel] = useState("");
  const [price, setPrice] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [comfyUrl, setComfyUrl] = useState("");
  const [workflow, setWorkflow] = useState("");
  const [limit, setLimit] = useState("");
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState<string>();
  const [tests, setTests] = useState<Record<string, { ok: boolean; message: string }>>({});
  useEffect(() => {
    const c = s.data?.config; if (!c) return;
    setModel(c.openai?.model ?? ""); setPrice(c.openai?.pricePerImageUsd?.toString() ?? ""); setBaseUrl(c.openai?.baseUrl ?? "");
    setComfyUrl(c.comfyui?.baseUrl ?? ""); setWorkflow(c.comfyui?.workflowFile ?? ""); setLimit(c.spendLimitUsdPerDay?.toString() ?? "");
  }, [s.data]);
  const fail = (e: Error) => setMsg(e.message);
  const save = () => {
    const config: ProviderSettings["config"] = {};
    if (model.trim()) config.openai = { model: model.trim(), ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}), ...(price ? { pricePerImageUsd: Number(price) } : {}) };
    if (comfyUrl.trim() && workflow.trim()) config.comfyui = { baseUrl: comfyUrl.trim(), workflowFile: workflow.trim() };
    if (limit) config.spendLimitUsdPerDay = Number(limit);
    return api.saveProviderSettings(config).then(() => { setMsg("Saved. Providers reloaded."); void s.reload(); }).catch(fail);
  };
  const d = s.data;
  return (
    <Panel title="Providers" right={<Button kind="primary" onClick={() => void save()}>Save</Button>}>
      {msg && <p className="mb-3 text-gold-400">{msg}</p>}
      {d?.warnings.map((w) => <p key={w} className="mb-1 text-bad">{w}</p>)}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <h3 className="font-medium">OpenAI Images <Pill tone="warn">untested against live API</Pill></h3>
          <label className="block text-ink-300">Model (required; check OpenAI’s current image models)<input aria-label="OpenAI model" value={model} onChange={(e) => setModel(e.target.value)} className={input} /></label>
          <label className="block text-ink-300">Price per image, USD (yours; enables spend limits)<input aria-label="Price per image" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className={input} /></label>
          <label className="block text-ink-300">Base URL (optional, https)<input aria-label="OpenAI base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={input} /></label>
          <div className="flex items-center gap-2 pt-1">
            <Pill tone={d?.keyPresent.openai ? "ok" : "idle"}>{d?.keyPresent.openai ? "API key stored" : "no API key"}</Pill>
            {d?.keyPresent.openai && d.canStoreKeys && <Button kind="danger" onClick={() => void api.deleteApiKey("openai").then(() => s.reload()).catch(fail)}>Delete key</Button>}
          </div>
          {d?.canStoreKeys ? (
            <div className="flex gap-2"><input aria-label="OpenAI API key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste API key" className={input} />
              <Button disabled={!key.trim()} onClick={() => void api.setApiKey("openai", key).then(() => { setKey(""); setMsg("Key saved to the macOS Keychain."); void s.reload(); }).catch(fail)}>Store</Button></div>
          ) : <p className="text-ink-400">No writable OS credential store on this platform. Set <code className="font-mono">OPENFORGE_KEY_OPENAI</code> in the environment.</p>}
          <p className="text-ink-400">Keys go to <b>{d?.credentialStore}</b>, never to files, logs or agents.</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-medium">ComfyUI (local) <Pill tone="warn">untested against live server</Pill></h3>
          <label className="block text-ink-300">Server URL (loopback only)<input aria-label="ComfyUI URL" value={comfyUrl} onChange={(e) => setComfyUrl(e.target.value)} placeholder="http://127.0.0.1:8188" className={input} /></label>
          <label className="block text-ink-300">Workflow file (API format, with {"{{prompt}}"} placeholders)<input aria-label="ComfyUI workflow file" value={workflow} onChange={(e) => setWorkflow(e.target.value)} placeholder="/absolute/path/workflow_api.json" className={input} /></label>
          <h3 className="pt-2 font-medium">Spending</h3>
          <label className="block text-ink-300">Daily limit, USD (needs a provider price)<input aria-label="Daily spend limit" value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" className={input} /></label>
          <p className="text-ink-400">Estimated spend today: ${d?.usageTodayUsd.toFixed(2) ?? "0.00"}. Estimates only; check your provider’s billing.</p>
        </div>
      </div>
      <h3 className="mb-2 mt-4 text-[11px] font-medium uppercase tracking-wider text-ink-300">Registered providers</h3>
      {!d?.providers.length ? <Empty>None.</Empty> : d.providers.map((p) => (
        <div key={p.id} className="flex items-center justify-between border-t border-ink-700 py-2 first:border-0">
          <span>{p.displayName} <span className="text-ink-400">· {p.assetCategories.join(", ")}</span></span>
          <span className="flex items-center gap-2">
            {tests[p.id] && <span className={tests[p.id]!.ok ? "text-ok" : "text-bad"}>{tests[p.id]!.message}</span>}
            {p.synthetic && <Pill tone="idle">synthetic</Pill>}
            <Button onClick={() => void api.testProvider(p.id).then((r) => setTests((t) => ({ ...t, [p.id]: r }))).catch(fail)}>Test connection</Button>
          </span>
        </div>))}
    </Panel>
  );
}

function Application() {
  const info = useAsync(() => api.appInfo(), []);
  const prefs = useAsync(() => api.getPrefs(), []);
  const set = (partial: Parameters<typeof api.setPrefs>[0]) => api.setPrefs(partial).then((p) => {
    document.documentElement.dataset.theme = p.theme === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : p.theme;
    void prefs.reload();
  });
  const i = info.data;
  return (
    <Panel title="Application">
      <div className="grid grid-cols-2 gap-6">
        <div className="space-y-3">
          <label className="block text-ink-300">Appearance
            <select aria-label="Theme" value={prefs.data?.theme ?? "dark"} onChange={(e) => void set({ theme: e.target.value as "system" | "dark" | "light" })} className="mt-1 block rounded border border-ink-600 bg-ink-700 px-2 py-1.5 text-ink-100">
              <option value="dark">Dark</option><option value="light">Light</option><option value="system">Match system</option>
            </select></label>
          <label className="flex items-center gap-2 text-ink-300"><input type="checkbox" checked={prefs.data?.notifications ?? true} onChange={(e) => void set({ notifications: e.target.checked })} />Notify when generation finishes in the background</label>
          <Button onClick={() => void api.revealDataDir()}>Open data folder</Button>
        </div>
        <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[12px]">
          <dt className="text-ink-400">Version</dt><dd>{i?.name} {i?.version} {i?.packaged ? "(packaged)" : "(development)"}</dd>
          <dt className="text-ink-400">Runtime</dt><dd>Electron {i?.electron} · Node {i?.node} · {i?.platform}/{i?.arch}</dd>
          <dt className="text-ink-400">Data</dt><dd className="font-mono break-all">{i?.dataDir}</dd>
          <dt className="text-ink-400">Gateway</dt><dd className="font-mono break-all">{i?.gatewayScript ?? "not found"}</dd>
        </dl>
      </div>
    </Panel>
  );
}

export function Settings() {
  const d = useAsync(() => api.dashboard(), []);
  return (
    <Page title="Settings" subtitle="Providers, credentials, permissions and data locations">
      <div className="space-y-4">
        <Application />
        {d.data?.project ? <Providers /> : <Panel title="Providers"><Empty>Open a project first.</Empty></Panel>}
        <Panel title="Permission model">
          <ul className="space-y-1.5">
            <li><Pill tone="ok">read</Pill> <span className="ml-2 text-ink-300">granted by default to every connection</span></li>
            <li><Pill tone="warn">modify</Pill> <span className="ml-2 text-ink-300">only when the gateway is started with <code className="font-mono">--allow modify</code></span></li>
            <li><Pill tone="bad">destructive / deployment</Pill> <span className="ml-2 text-ink-300">grant plus per-operation approval; no tool uses these levels yet</span></li>
          </ul>
        </Panel>
        <Panel title="Data locations">
          <dl className="grid grid-cols-[150px_1fr] gap-y-1.5">
            <dt className="text-ink-400">Project data</dt><dd className="font-mono text-[12px]">{d.data?.root ? `${d.data.root}/.openforge/` : "—"}</dd>
            <dt className="text-ink-400">Audit log (SQLite)</dt><dd className="font-mono text-[12px]">~/.openforge/state/{d.data?.project?.id ?? "<project-id>"}.sqlite</dd>
            <dt className="text-ink-400">Provider settings</dt><dd className="font-mono text-[12px]">~/.openforge/providers.json (no secrets)</dd>
            <dt className="text-ink-400">API keys</dt><dd>OS credential store only</dd>
          </dl>
        </Panel>
      </div>
    </Page>
  );
}
