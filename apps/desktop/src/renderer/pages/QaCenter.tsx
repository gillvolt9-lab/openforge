import { useState } from "react";
import { api } from "../api";
import type { CheckView } from "../../shared/api";
import { ago, Button, Empty, Page, Panel, Pill, useAsync } from "../ui";

export function QaCenter() {
  const runs = useAsync(() => api.qaRuns(), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const run = () => { setBusy(true); api.runQa().then(() => runs.reload()).catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); };
  const [checks, setChecks] = useState<CheckView[]>();
  const [checking, setChecking] = useState(false);
  const runChecks = () => { setChecking(true); api.runProjectChecks().then(setChecks).catch((e: Error) => setErr(e.message)).finally(() => setChecking(false)); };
  const latest = runs.data?.[0];
  return (
    <Page title="QA Center" subtitle="Runs the repository's real test suite. Results are parsed from the runner's output."
      actions={<><Button disabled={checking} onClick={runChecks}>{checking ? "Checking…" : "Check project (Luau/Rojo)"}</Button><Button kind="primary" disabled={busy} onClick={run}>{busy ? "Running…" : "Run tests"}</Button></>}>
      {err && <p className="mb-3 text-bad">{err}</p>}
      {checks && (
        <div className="mb-4"><Panel title="Active project checks (real tools; skipped ≠ passed)">
          {checks.map((c) => (
            <div key={c.name} className="border-t border-ink-700 py-2 first:border-0 first:pt-0">
              <div className="flex items-center justify-between"><span className="font-medium">{c.name} <span className="text-ink-400">({c.tool}, {c.durationMs} ms)</span></span><Pill tone={c.status === "passed" ? "ok" : c.status === "failed" || c.status === "error" ? "bad" : "idle"}>{c.status}</Pill></div>
              <p className="text-ink-300">{c.summary}</p>
              {c.findings.slice(0, 25).map((f, i) => <p key={i} className={`font-mono text-[11px] ${f.severity === "error" ? "text-bad" : "text-gold-400"}`}>{f.file}{f.line ? `:${f.line}` : ""} {f.code ?? ""} {f.message}</p>)}
            </div>))}
        </Panel></div>)}
      {!latest ? <Empty>No runs this session.</Empty> : (
        <Panel title={`Latest run — ${latest.passed} passed, ${latest.failed} failed, ${latest.total} total · ${latest.ms} ms · ${ago(latest.startedAt)}`}>
          {latest.error && <p className="mb-2 text-bad">{latest.error}</p>}
          {latest.results.map((r) => (
            <div key={r.file + r.name} className="border-t border-ink-700 py-1.5 first:border-0">
              <div className="flex items-center justify-between gap-3"><span>{r.name}</span><span className="flex items-center gap-2 text-ink-400">{r.ms} ms <Pill tone={r.status === "passed" ? "ok" : "bad"}>{r.status}</Pill></span></div>
              {r.message && <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-bad">{r.message}</pre>}
            </div>))}
        </Panel>)}
      {(runs.data?.length ?? 0) > 1 && (
        <div className="mt-4"><Panel title="Previous runs (this session)">
          {runs.data!.slice(1).map((r) => <p key={r.id} className="py-0.5">{ago(r.startedAt)} — {r.passed}/{r.total} passed, {r.failed} failed</p>)}
        </Panel></div>)}
    </Page>
  );
}
