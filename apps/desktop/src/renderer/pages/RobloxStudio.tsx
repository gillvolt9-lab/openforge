import { useEffect, useState } from "react";
import { lineDiff } from "./diff";
import { api } from "../api";
import type { StudioOp, StudioStatus } from "../../shared/api";
import { ago, Button, Code, Empty, Page, Panel, Pill, useAsync } from "../ui";

const tone = (s: string) => (s === "verified" || s === "executed" ? "ok" : s === "failed" || s === "denied" ? "bad" : s === "requested" ? "warn" : "idle") as "ok" | "bad" | "warn" | "idle";

/** Line diff of the script as it is in Studio now against the proposed source. */
function ScriptReview({ op }: { op: StudioOp }) {
  const proposed = (op.args as { source: string }).source;
  const [current, setCurrent] = useState<string | null>();
  useEffect(() => { void api.studioScriptSource(op.id).then(setCurrent).catch(() => setCurrent(null)); }, [op.id]);
  return (
    <div className="mt-2">
      <p className="mb-1 text-gold-400">{current === undefined ? "Reading the current script…" : current === null ? "Could not read the current script; showing the proposed source only." : "Changes to the current script (− removed, + added):"}</p>
      <div className="max-h-72 overflow-auto"><Code>{current == null ? proposed : lineDiff(current, proposed).map((l, i) => (
        <span key={i} className={`block ${l.kind === "+" ? "text-ok" : l.kind === "-" ? "text-bad" : "text-ink-400"}`}>{l.kind} {l.text}</span>))}</Code></div>
    </div>
  );
}

/** Changes proposed by agents, waiting for a human. Also shown on Change Review. */
export function Approvals({ ops, onChange }: { ops: StudioOp[]; onChange: () => void }) {
  const pending = ops.filter((o) => o.state === "requested" && o.level !== "read");
  return (
    <Panel title={`Studio changes awaiting approval (${pending.length})`}>
      {!pending.length ? <Empty>Nothing waiting. Changes proposed by agents appear here before Studio sees them.</Empty> : pending.map((o) => (
        <div key={o.id} className="border-t border-ink-700 py-3 first:border-0 first:pt-0">
          <div className="flex items-start justify-between gap-3">
            <div><p className={o.level === "destructive" ? "font-medium text-bad" : "font-medium"}>{o.summary}</p><p className="text-ink-400">{o.requester} · {o.op} · {ago(o.createdAt)}</p></div>
            <span className="flex gap-2">
              <Button kind="primary" onClick={() => void api.studioApprove(o.id).then(onChange)}>Approve</Button>
              <Button kind="danger" onClick={() => void api.studioDeny(o.id).then(onChange)}>Deny</Button>
            </span>
          </div>
          {o.op === "script.write" && <ScriptReview op={o} />}
          <details className="mt-1"><summary className="cursor-pointer text-ink-300">Exact arguments</summary><Code>{JSON.stringify(o.args, null, 2)}</Code></details>
        </div>))}
    </Panel>
  );
}

export function RobloxStudio() {
  const s = useAsync<StudioStatus>(() => api.studioStatus(), [], 1000);
  const [msg, setMsg] = useState<string>();
  const d = s.data;
  return (
    <Page title="Roblox Studio" subtitle="Local bridge to the OpenForge Studio plugin. Every change needs your approval and is read back to verify it.">
      {!d ? <Empty>Starting bridge…</Empty> : (
        <div className="space-y-4">
          {d.error && <p className="text-bad">Bridge failed to start: {d.error}</p>}
          <div className="grid grid-cols-2 gap-4">
            <Panel title="Connect Studio">
              <ol className="list-decimal space-y-1 pl-5 text-ink-300">
                <li>{d.pluginInstalled ? "Plugin installed." : "Install the plugin below."} Restart Studio after installing.</li>
                <li>In Studio: Plugins → OpenForge. Allow the HTTP permission prompt for localhost.</li>
                <li>Enter port <b className="text-ink-100">{d.port}</b> and this code:</li>
              </ol>
              <p className="my-3 font-mono text-2xl tracking-[0.3em] text-gold-400" aria-label="Pairing code">{d.pairingCode}</p>
              <div className="flex gap-2">
                <Button onClick={() => void api.studioNewCode().then(s.reload)}>New code</Button>
                <Button kind="primary" disabled={!d.pluginBundled} onClick={() => void api.studioInstallPlugin().then((r) => { setMsg(r.message); void s.reload(); })}>{d.pluginInstalled ? "Reinstall plugin" : "Install plugin"}</Button>
              </div>
              {msg && <p className="mt-2 text-gold-400">{msg}</p>}
              {!d.pluginBundled && <p className="mt-2 text-bad">This build does not include the plugin.</p>}
              <p className="mt-2 text-ink-400">Studio sessions are shared by all projects: check who is asking before you approve a change.</p>
            </Panel>
            <Panel title={`Sessions (${d.sessions.length})`}>
              {!d.sessions.length ? <Empty>No Studio session connected.</Empty> : d.sessions.map((x) => (
                <div key={x.id} className="flex items-center justify-between py-1.5">
                  <span>{x.studio.placeName ?? "Unnamed place"} <span className="text-ink-400">· {x.studio.mode} · plugin {x.pluginVersion}</span></span>
                  <Pill tone="ok">connected {ago(x.connectedAt)}</Pill>
                </div>))}
            </Panel>
          </div>
          <Approvals ops={d.ops} onChange={() => void s.reload()} />
          <Panel title="Recent operations">
            {!d.ops.length ? <Empty>None yet.</Empty> : (
              <table className="w-full text-left"><tbody>{d.ops.map((o) => (
                <tr key={o.id} className="border-t border-ink-700 first:border-0">
                  <td className="py-1 pr-3 text-ink-400">{ago(o.createdAt)}</td><td className="pr-3">{o.requester}</td>
                  <td className="pr-3">{o.summary}{o.error && <span className="block text-bad">{o.error.message}</span>}</td>
                  <td className="text-right"><Pill tone={tone(o.state)}>{o.state}</Pill></td>
                </tr>))}</tbody></table>)}
          </Panel>
        </div>)}
    </Page>
  );
}
