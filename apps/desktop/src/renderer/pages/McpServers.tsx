import { useState } from "react";
import { api } from "../api";
import type { ToolView } from "../../shared/api";
import { Button, Empty, Page, Panel, Pill } from "../ui";

export function McpServers() {
  const [res, setRes] = useState<{ tools: ToolView[]; resources: string[] }>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const probe = () => { setBusy(true); api.probeGateway().then((r) => { setRes(r); setErr(undefined); }).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); };
  return (
    <Page title="MCP Servers" subtitle="OpenForge gateway: stdio (local agents) and Streamable HTTP (127.0.0.1, bearer token)"
      actions={<Button kind="primary" disabled={busy} onClick={probe}>{busy ? "Connecting…" : "Probe gateway"}</Button>}>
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
