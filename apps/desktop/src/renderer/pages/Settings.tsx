import { api } from "../api";
import { Providers } from "../providers";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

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
