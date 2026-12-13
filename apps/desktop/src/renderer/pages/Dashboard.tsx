import { api } from "../api";
import { ago, Empty, Pill, Page, Panel, useAsync } from "../ui";

export function Dashboard() {
  const { data: d, error } = useAsync(() => api.dashboard(), [], 2000);
  if (error) return <Page title="Dashboard"><p className="text-bad">{error}</p></Page>;
  if (!d) return <Page title="Dashboard"><Empty>Loading…</Empty></Page>;
  return (
    <Page title="Dashboard" subtitle={d.project ? `${d.project.name} — ${d.root}` : "No project open"}>
      {!d.project && <Panel title="Get started"><p>Open or create a project on the <b>Projects</b> page. All numbers below stay empty until you do.</p></Panel>}
      <div className="mt-4 grid grid-cols-3 gap-4">
        <Panel title="Connected agents">
          {d.agents.length === 0 ? <Empty>No agent has called the gateway for this project yet.</Empty> :
            d.agents.map((a) => (
              <div key={a.name} className="flex items-center justify-between py-1">
                <span>{a.name}</span><span className="text-ink-400">{a.calls} calls · {ago(a.lastActivity)}</span>
              </div>))}
        </Panel>
        <Panel title="Generation jobs">
          {d.jobs.length === 0 ? <Empty>No jobs this session.</Empty> :
            d.jobs.slice(0, 5).map((j) => (
              <div key={j.id} className="flex items-center justify-between py-1">
                <span className="truncate pr-2">{j.prompt}</span>
                <Pill tone={j.status === "succeeded" ? "ok" : j.status === "failed" ? "bad" : j.status === "cancelled" ? "idle" : "warn"}>{j.status}</Pill>
              </div>))}
        </Panel>
        <Panel title="Assets & approvals">
          <p className="text-2xl font-semibold">{d.assets}</p>
          <p className="text-ink-400">assets in library</p>
          <p className="mt-3"><span className="text-gold-400">{d.pendingApprovals}</span> pending approval</p>
        </Panel>
        <Panel title="Providers">
          {d.providers.map((p) => (
            <div key={p.id} className="py-1">
              <div className="flex items-center justify-between"><span>{p.displayName}</span>{p.synthetic && <Pill tone="warn">synthetic</Pill>}</div>
              <p className="text-ink-400">{p.assetCategories.join(", ")}</p>
            </div>))}
          {d.providers.length === 0 && <Empty>None registered.</Empty>}
        </Panel>
        <Panel title="Tasks & spend">
          <p><span className="text-2xl font-semibold">{d.tasks.inProgress}</span> <span className="text-ink-400">in progress</span> · {d.tasks.open} open · {d.tasks.done} done</p>
          <p className="mt-3 text-ink-400">Estimated provider spend today: <span className="text-ink-100">${d.spendTodayUsd.toFixed(2)}</span></p>
        </Panel>
        <Panel title="QA status">
          {d.lastQa ? (
            <>
              <Pill tone={d.lastQa.failed || d.lastQa.error ? "bad" : "ok"}>{d.lastQa.error ? "error" : `${d.lastQa.passed}/${d.lastQa.total} passed`}</Pill>
              <p className="mt-2 text-ink-400">Last run {ago(d.lastQa.startedAt)} · {d.lastQa.ms} ms</p>
            </>) : <Empty>No QA run yet. Use the QA Center.</Empty>}
        </Panel>
        <Panel title="System health">
          <ul className="space-y-1">
            <li className="flex justify-between"><span>SQLite audit log</span><Pill tone={d.health.sqlite ? "ok" : "bad"}>{d.health.sqlite ? "ok" : "down"}</Pill></li>
            <li className="flex justify-between"><span>MCP gateway build</span><Pill tone={d.health.gatewayBuilt ? "ok" : "bad"}>{d.health.gatewayBuilt ? "built" : "missing"}</Pill></li>
            <li className="flex justify-between text-ink-400"><span>Node / Electron</span><span>{d.health.node} / {d.health.electron}</span></li>
          </ul>
        </Panel>
      </div>
      <div className="mt-4">
        <Panel title="Recent operations (audit log)">
          {d.recentEvents.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
            <table className="w-full text-left"><tbody>
              {d.recentEvents.map((e) => (
                <tr key={e.id} className="border-t border-ink-700 first:border-0">
                  <td className="py-1 pr-3 text-ink-400">{ago(e.ts)}</td><td className="pr-3">{e.actor}</td>
                  <td className="pr-3 font-mono text-[12px]">{e.tool}</td><td className="pr-3 text-ink-400">{e.level}</td>
                  <td><Pill tone={e.state === "verified" || e.state === "executed" ? "ok" : e.state === "denied" || e.state === "failed" ? "bad" : "idle"}>{e.state}</Pill></td>
                </tr>))}
            </tbody></table>)}
        </Panel>
      </div>
    </Page>
  );
}
