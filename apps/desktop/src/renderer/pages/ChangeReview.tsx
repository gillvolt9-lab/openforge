import { api } from "../api";
import { ago, Empty, Page, Panel, Pill, useAsync } from "../ui";
import { Approvals } from "./RobloxStudio";

export function ChangeReview() {
  const assets = useAsync(() => api.listAssets(), [], 2000);
  const events = useAsync(() => api.events(60), [], 2000);
  const studio = useAsync(() => api.studioStatus(), [], 1500);
  const pending = (assets.data ?? []).filter((a) => a.approval === "pending");
  const writes = (events.data ?? []).filter((e) => e.level !== "read");
  return (
    <Page title="Change Review" subtitle="Pending approvals and every non-read operation">
      <div className="mb-4"><Approvals ops={studio.data?.ops ?? []} onChange={() => void studio.reload()} /></div>
      <Panel title={`Assets awaiting approval (${pending.length})`}>
        {pending.length ? pending.map((a) => <p key={a.id} className="py-1">{a.prompt} <span className="text-ink-400">· {a.provider} · approve in Asset Library</span></p>) : <Empty>Nothing pending.</Empty>}
      </Panel>
      <div className="mt-4" />
      <Panel title="Operation audit (requested → approved → executed → verified)">
        {!writes.length ? <Empty>No modify/destructive/deployment operations recorded.</Empty> : (
          <table className="w-full text-left"><tbody>
            {writes.map((e) => (
              <tr key={e.id} className="border-t border-ink-700 first:border-0">
                <td className="py-1 pr-3 text-ink-400">{ago(e.ts)}</td><td className="pr-3">{e.actor}</td><td className="pr-3 font-mono text-[12px]">{e.tool}</td>
                <td className="pr-3 text-ink-400">{e.level}</td>
                <td><Pill tone={e.state === "verified" || e.state === "executed" ? "ok" : e.state === "denied" || e.state === "failed" ? "bad" : "idle"}>{e.state}</Pill></td>
              </tr>))}
          </tbody></table>)}
      </Panel>
      <p className="mt-4 text-ink-400">File-diff review arrives with script write tools (M6/M7); today the only writes are generated assets.</p>
    </Page>
  );
}
