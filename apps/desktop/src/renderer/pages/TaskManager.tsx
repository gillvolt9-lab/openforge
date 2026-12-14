import { useState } from "react";
import { api } from "../api";
import type { TaskContextView } from "../../shared/api";
import { ago, Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

const tone = (s: string) => (s === "done" ? "ok" : s === "blocked" ? "bad" : s === "in_progress" ? "warn" : "idle") as "ok" | "bad" | "warn" | "idle";

export function TaskManager() {
  const tasks = useAsync(() => api.listTasks(), [], 2000);
  const agents = useAsync(() => api.agentProfiles(), [], 3000);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [ctx, setCtx] = useState<TaskContextView>();
  const [err, setErr] = useState<string>();
  const fail = (e: Error) => setErr(e.message);
  return (
    <Page title="Task Manager" subtitle="Shared task state, ownership and structured handoffs between agents">
      {err && <p className="mb-3 text-bad">{err}</p>}
      <div className="grid grid-cols-[1fr_420px] gap-4">
        <div className="space-y-4">
          <Panel title="New task">
            <input aria-label="Task title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="mb-2 w-full rounded border border-ink-600 bg-ink-950 px-2 py-1.5 outline-none focus:border-gold-500" />
            <textarea aria-label="Task description" value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="What needs doing (agents read this)" className="mb-2 w-full resize-none rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500" />
            <Button kind="primary" disabled={!title.trim()} onClick={() => void api.createTask(title, desc).then(() => { setTitle(""); setDesc(""); void tasks.reload(); }).catch(fail)}>Create</Button>
          </Panel>
          <Panel title="Registered agents">
            {!agents.data?.length ? <Empty>No agent has declared capabilities yet (openforge_agent_register).</Empty> : agents.data.map((a) => (
              <p key={a.name} className="py-0.5">{a.name} <span className="text-ink-400">· {a.capabilities.join(", ")}</span></p>))}
          </Panel>
          <Panel title={`Tasks (${tasks.data?.length ?? 0})`}>
            {!tasks.data?.length ? <Empty>No tasks. Agents can create and claim tasks through the gateway.</Empty> : tasks.data.map((t) => (
              <div key={t.id} className="border-t border-ink-700 py-2.5 first:border-0 first:pt-0">
                <div className="flex items-center justify-between gap-3">
                  <button className="text-left font-medium hover:text-gold-400" onClick={() => void api.taskContext(t.id).then(setCtx).catch(fail)}>{t.title}</button>
                  <span className="flex items-center gap-2"><Pill tone={tone(t.status)}>{t.status.replace("_", " ")}</Pill>{t.owner && <span className="text-ink-300">{t.owner}</span>}</span>
                </div>
                {t.claimedFiles.length > 0 && <p className="mt-1 font-mono text-[11px] text-ink-400">{t.claimedFiles.join(", ")}</p>}
                <p className="text-[11px] text-ink-400">updated {ago(t.updatedAt)}</p>
              </div>))}
          </Panel>
        </div>
        <Panel title="Handoff context package">
          {!ctx ? <Empty>Select a task to see what the next agent would receive.</Empty> : (
            <div className="space-y-3">
              <p className="text-ink-300">{ctx.note}</p>
              <div><h3 className="font-medium">{ctx.task.title}</h3><p className="text-ink-300">{ctx.task.description || "No description."}</p></div>
              {ctx.conflicts.length > 0 && <div className="rounded border border-bad/40 p-2 text-bad">File conflicts: {ctx.conflicts.map((c) => `${c.path} (${c.owner})`).join(", ")}</div>}
              {ctx.handoffs.length === 0 ? <p className="text-ink-400">No handoffs recorded yet.</p> : ctx.handoffs.map((h) => (
                <div key={h.id} className="rounded border border-ink-700 p-2.5">
                  <p className="text-ink-400">from <b>{h.fromAgent}</b>{h.toAgent ? ` → ${h.toAgent}` : ""} · {ago(h.createdAt)}</p>
                  <p className="my-1">{h.summary}</p>
                  {([["Decisions", h.decisions], ["Files changed", h.filesChanged], ["Validation reported", h.validation], ["Outstanding", h.outstanding]] as const).map(([label, items]) => items.length > 0 && (
                    <div key={label}><p className="text-[11px] uppercase text-ink-400">{label}</p><ul className="list-disc pl-5">{items.map((i, k) => <li key={k}>{i}</li>)}</ul></div>))}
                </div>))}
              {ctx.suggestedAgents.length > 0 && <p className="text-ink-300">Suggested for this task: {ctx.suggestedAgents.join(", ")}</p>}
              <div><p className="text-[11px] uppercase text-ink-400">Timeline</p>{ctx.timeline.map((e, i) => <p key={i} className="text-[12px]"><span className="text-ink-400">{ago(e.ts)}</span> {e.agent} · {e.event}{e.detail ? `: ${e.detail}` : ""}</p>)}</div>
              {(ctx.task.status === "done" || ctx.task.status === "blocked") && <Button onClick={() => void api.reopenTask(ctx.task.id).then(() => { setCtx(undefined); void tasks.reload(); }).catch(fail)}>Retry (reopen)</Button>}
              {ctx.task.owner && <Button kind="danger" onClick={() => void api.forceReleaseTask(ctx.task.id).then(() => { setCtx(undefined); void tasks.reload(); }).catch(fail)}>Force release (human override)</Button>}
            </div>)}
        </Panel>
      </div>
    </Page>
  );
}
