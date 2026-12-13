import { useState } from "react";
import { api } from "../api";
import { Button, Page, Panel, Empty, useAsync } from "../ui";
import { VisualProfilePanel } from "./VisualProfile";

export function Projects() {
  const dash = useAsync(() => api.dashboard(), []);
  const recent = useAsync(() => api.recentProjects(), []);
  const [err, setErr] = useState<string>();
  const run = (p: Promise<unknown>) => p.then(() => { setErr(undefined); void dash.reload(); void recent.reload(); }).catch((e: Error) => setErr(e.message));
  return (
    <Page title="Projects" subtitle="Each project is isolated: agents only see the project they are connected to."
      actions={<Button kind="primary" onClick={() => run(api.openProject())}>Open or create project…</Button>}>
      {err && <p className="mb-3 text-bad">{err}</p>}
      <Panel title="Active project">
        {dash.data?.project ? (
          <dl className="grid grid-cols-[110px_1fr] gap-y-1.5">
            <dt className="text-ink-400">Name</dt><dd>{dash.data.project.name}</dd>
            <dt className="text-ink-400">ID</dt><dd className="font-mono text-[12px]">{dash.data.project.id}</dd>
            <dt className="text-ink-400">Platform</dt><dd>{dash.data.project.platform}</dd>
            <dt className="text-ink-400">Root</dt><dd className="font-mono text-[12px]">{dash.data.root}</dd>
            <dt className="text-ink-400">Created</dt><dd>{dash.data.project.createdAt}</dd>
          </dl>) : <Empty>No project open.</Empty>}
      </Panel>
      <div className="mt-4" />
      <Panel title="Recent">
        {recent.data?.length ? recent.data.map((p) => (
          <div key={p} className="flex items-center justify-between py-1">
            <span className="font-mono text-[12px]">{p}</span>
            <Button onClick={() => run(api.openProjectAt(p, false))}>Open</Button>
          </div>)) : <Empty>No recent projects.</Empty>}
      </Panel>
      {dash.data?.project && <div className="mt-4"><VisualProfilePanel /></div>}
      <p className="mt-4 text-ink-400">Choosing a folder creates a <code className="font-mono">.openforge/</code> directory in it (manifest, rules, assets). Nothing else in the folder is modified.</p>
    </Page>
  );
}
