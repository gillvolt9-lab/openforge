import { useState } from "react";
import { api } from "../api";
import { ago, Button, Code, Empty, Page, Panel, Pill, useAsync } from "../ui";

export function Agents() {
  const [allow, setAllow] = useState("read");
  const dash = useAsync(() => api.dashboard(), [], 2000);
  const snip = useAsync(() => (dash.data?.project ? api.gatewaySnippets(allow) : Promise.resolve(undefined)), [allow, dash.data?.project?.id]);
  return (
    <Page title="AI Agents" subtitle="Agents connect to the OpenForge gateway over MCP. OpenForge does not depend on any one model or vendor.">
      <Panel title="Observed connections (from the audit log)">
        {dash.data?.agents.length ? (
          <table className="w-full text-left">
            <thead className="text-ink-400"><tr><th className="pb-1 font-normal">Agent (self-reported)</th><th className="font-normal">Calls</th><th className="font-normal">Denied</th><th className="font-normal">Last tool</th><th className="font-normal">Last seen</th></tr></thead>
            <tbody>{dash.data.agents.map((a) => (
              <tr key={a.name} className="border-t border-ink-700"><td className="py-1.5">{a.name}</td><td>{a.calls}</td><td>{a.denied}</td><td className="font-mono text-[12px]">{a.lastTool}</td><td className="text-ink-400">{ago(a.lastActivity)}</td></tr>))}</tbody>
          </table>) : <Empty>No agent has connected to this project yet. Use a snippet below.</Empty>}
        <p className="mt-3 text-ink-400">Agent names are what each client reports during MCP initialisation. They identify, but do not authenticate, a client; the permission grant is set by whoever starts the gateway.</p>
      </Panel>
      <div className="mt-4" />
      <Panel title="Connect an agent" right={
        <label className="flex items-center gap-2 text-ink-300">Grant
          <select value={allow} onChange={(e) => setAllow(e.target.value)} className="rounded border border-ink-600 bg-ink-700 px-2 py-1 text-ink-100">
            <option value="read">read-only</option><option value="read,modify">read + modify</option>
          </select>
        </label>}>
        {!snip.data ? <Empty>Open a project first.</Empty> : (
          <div className="space-y-4">
            <div><h3 className="mb-1 flex items-center gap-2 font-medium">Claude Code <Pill tone="ok">stdio</Pill></h3><Code>{snip.data.claudeCode}</Code></div>
            <div><h3 className="mb-1 flex items-center gap-2 font-medium">Codex CLI <Pill tone="ok">stdio</Pill></h3><Code>{snip.data.codexToml}</Code></div>
            <div><h3 className="mb-1 font-medium">Any MCP client (JSON)</h3><Code>{snip.data.genericJson}</Code></div>
            <div><h3 className="mb-1 flex items-center gap-2 font-medium">ChatGPT / remote clients <Pill tone="idle">not supported yet</Pill></h3><p className="text-ink-300">{snip.data.httpNote}</p></div>
            <Button onClick={() => void navigator.clipboard.writeText(snip.data!.claudeCode)}>Copy Claude Code command</Button>
          </div>)}
      </Panel>
    </Page>
  );
}
