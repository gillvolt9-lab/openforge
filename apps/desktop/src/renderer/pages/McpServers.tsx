import { useState } from "react";
import { api } from "../api";
import type { ToolView } from "../../shared/api";
import { Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

function Agents() {
  const [allowWrite, setAllowWrite] = useState(true);
  const list = useAsync(() => api.connections(allowWrite), [allowWrite]);
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState("");
  const act = (id: string, fn: () => Promise<string | null>) => { setBusy(id); fn().then((m) => { if (m) setMsg(m); return list.reload(); }).catch((e: Error) => setMsg(e.message)).finally(() => setBusy("")); };
  return (
    <Panel title="1 · Connect your AI agent">
      <label className="mb-3 flex items-center gap-2 text-ink-300"><input type="checkbox" checked={allowWrite} onChange={(e) => setAllowWrite(e.target.checked)} />Let the agent generate assets and save files in the project</label>
      {msg && <p role="status" className="mb-2 text-gold-400">{msg}</p>}
      {list.error && <p className="mb-2 text-bad">{list.error}</p>}
      {!list.data ? <Empty>{list.error ? "Open a project first." : "Checking…"}</Empty> : list.data.map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-3 border-t border-ink-700 py-2 first:border-0 first:pt-0">
          <span><span className="font-medium">{c.label}</span> <span className="text-ink-400">· {c.detail}</span></span>
          <span className="flex items-center gap-2">
            <Pill tone={c.connected ? "ok" : c.available ? "idle" : "warn"}>{c.connected ? "connected" : c.available ? "not connected" : "not found"}</Pill>
            <Button kind={c.connected ? "default" : "primary"} disabled={!c.available || busy === c.id} onClick={() => act(c.id, () => api.connectClient(c.id, allowWrite))}>{c.connected ? "Reconnect" : "Connect"}</Button>
            {c.connected && <Button kind="danger" onClick={() => act(c.id, () => api.disconnectClient(c.id))}>Disconnect</Button>}
          </span>
        </div>))}
      <p className="mt-3 text-ink-400">The agent always works on the project that is open here. Then ask it things like “make me a pet shop screen” or “give me a sword slash animation”.</p>
    </Panel>
  );
}

function Studio() {
  const s = useAsync(() => api.studioStatus(), [], 2000);
  const [msg, setMsg] = useState<string>();
  const d = s.data;
  const paired = !!d?.sessions.length;
  return (
    <Panel title="2 · Connect Roblox Studio" right={<Pill tone={paired ? "ok" : "idle"}>{paired ? `connected${d!.sessions[0]!.studio.placeName ? ` · ${d!.sessions[0]!.studio.placeName}` : ""}` : "not connected"}</Pill>}>
      {msg && <p role="status" className="mb-2 text-gold-400">{msg}</p>}
      {d?.error && <p className="mb-2 text-bad">{d.error}</p>}
      <ol className="list-decimal space-y-2 pl-5 text-ink-300">
        <li><Button kind={d?.pluginInstalled ? "default" : "primary"} disabled={!d?.pluginBundled} onClick={() => void api.studioInstallPlugin().then((m) => setMsg(m.message)).catch((e: Error) => setMsg(e.message))}>{d?.pluginInstalled ? "Reinstall plugin" : "Install plugin"}</Button>{d?.pluginInstalled && <span className="ml-2 text-ok">installed</span>}</li>
        <li>Open your place in Roblox Studio and click <b>OpenForge</b> in the Plugins tab.</li>
        <li>Paste this code and press Connect: <code className="select-all rounded border border-ink-600 bg-ink-950 px-2 py-1 font-mono text-[15px] text-gold-400">{d?.pairingCode ?? "…"}</code></li>
      </ol>
      <p className="mt-3 text-ink-400">Every change an agent wants to make in Studio appears on the Roblox Studio page for you to approve.</p>
    </Panel>
  );
}

export function McpServers() {
  const [res, setRes] = useState<{ tools: ToolView[]; resources: string[] }>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const probe = () => { setBusy(true); api.probeGateway().then((r) => { setRes(r); setErr(undefined); }).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); };
  return (
    <Page title="Connect" subtitle="Claude, Codex and Roblox Studio"
      actions={<Button disabled={busy} onClick={probe}>{busy ? "Connecting…" : "Probe gateway"}</Button>}>
      <div className="mb-4 space-y-4"><Agents /><Studio /></div>
      <p className="mb-4 text-ink-300">“Probe” launches the built gateway as a child process, connects as a real MCP client and lists what it advertises. Nothing here is hard-coded.</p>
      {err && <p className="mb-3 text-bad">{err}</p>}
      {!res ? <Empty>Not probed yet.</Empty> : (
        <div className="space-y-4">
          <Panel title={`Tools (${res.tools.length})`}>
            {res.tools.map((t) => (
              <div key={t.name} className="border-t border-ink-700 py-2 first:border-0 first:pt-0">
                <div className="flex items-center gap-2"><span className="font-mono text-[12px]">{t.name}</span><Pill tone={t.readOnly ? "ok" : "warn"}>{t.readOnly ? "read" : "modify"}</Pill></div>
                <p className="mt-0.5 text-ink-400">{t.description}</p>
              </div>))}
          </Panel>
          <Panel title="Resources">{res.resources.map((r) => <p key={r} className="font-mono text-[12px]">{r}</p>)}</Panel>
        </div>)}
    </Page>
  );
}
