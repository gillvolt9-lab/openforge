import { api } from "../api";
import { useState } from "react";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

export function Integrations() {
  const tc = useAsync(() => api.toolchain(), []);
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const missing = (tc.data ?? []).filter((t) => ["rojo", "lune", "selene"].includes(t.name) && !t.found);
  return (
    <Page title="Integrations" subtitle="Detected on this machine (real lookups, not assumptions)"
      actions={missing.length > 0 ? <Button kind="primary" disabled={busy} onClick={() => { setBusy(true); void api.installToolchain().then((r) => { setMsg(r.message); void tc.reload(); }).finally(() => setBusy(false)); }}>{busy ? "Installing…" : `Install ${missing.map((m) => m.name).join(", ")}`}</Button> : undefined}>
      {msg && <p className="mb-3 text-gold-400">{msg}</p>}
      {missing.length > 0 && <p className="mb-3 text-ink-300">Luau syntax, Selene and Rojo checks are skipped until these are installed. Installation uses Rokit and downloads release binaries after you confirm.</p>}
      <Panel title="Toolchain">
        {!tc.data ? <Empty>Checking…</Empty> : tc.data.map((t) => (
          <div key={t.name} className="flex items-center justify-between border-t border-ink-700 py-2 first:border-0 first:pt-0">
            <div><span className="font-medium">{t.name}</span> <span className="text-ink-400">— {t.purpose}</span>
              {t.found && <p className="font-mono text-[11px] text-ink-400">{t.path} · {t.version}</p>}</div>
            <Pill tone={t.found ? "ok" : "idle"}>{t.found ? "found" : "not found"}</Pill>
          </div>))}
      </Panel>
      <div className="mt-4"><Panel title="Blender add-on">
        <p className="mb-2 text-ink-300">Inspect and clean up meshes in Blender and send them to this project’s inbox. In Blender: Preferences → Add-ons → Install from Disk, then enable OpenForge.</p>
        <Button onClick={() => void api.saveBlenderAddon().then((f) => f && setMsg(`Saved ${f}`))}>Save add-on…</Button>
      </Panel></div>
      <p className="mt-4 text-ink-400">Rojo, Lune and Selene power the project checks; Blender powers 3D cleanup. Nothing here is required to launch OpenForge.</p>
    </Page>
  );
}
