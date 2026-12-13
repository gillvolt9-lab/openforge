import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

export function Page({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="drag flex items-center justify-between border-b border-ink-700 px-6 py-3.5">
        <div>
          <h1 className="text-[15px] font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-ink-400">{subtitle}</p>}
        </div>
        <div className="nodrag flex gap-2">{actions}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-6">{children}</div>
    </div>
  );
}

export function Panel({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-md border border-ink-700 bg-ink-800">
      {title && (
        <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5">
          <h2 className="text-[11px] font-medium uppercase tracking-wider text-ink-300">{title}</h2>
          {right}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Button({ children, onClick, kind = "default", disabled, title }: { children: ReactNode; onClick?: () => void; kind?: "default" | "primary" | "danger"; disabled?: boolean; title?: string }) {
  const base = "rounded px-3 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";
  const styles = {
    default: "border border-ink-600 bg-ink-700 hover:bg-ink-600",
    primary: "bg-gold-500 text-ink-950 hover:bg-gold-400",
    danger: "border border-bad/50 text-bad hover:bg-bad/10",
  }[kind];
  return <button title={title} disabled={disabled} onClick={onClick} className={`${base} ${styles}`}>{children}</button>;
}

export function Pill({ tone, children }: { tone: "ok" | "bad" | "warn" | "idle"; children: ReactNode }) {
  const c = { ok: "text-ok border-ok/40", bad: "text-bad border-bad/40", warn: "text-gold-400 border-gold-500/40", idle: "text-ink-300 border-ink-600" }[tone];
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${c}`}><span className="size-1.5 rounded-full bg-current" />{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-ink-400">{children}</p>;
}

export function Code({ children }: { children: ReactNode }) {
  return <pre className="overflow-auto rounded border border-ink-700 bg-ink-950 p-3 font-mono text-[11.5px] leading-relaxed text-ink-100">{children}</pre>;
}

/** Load async data; `reload` re-runs it. Errors are surfaced, never swallowed. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], pollMs?: number) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(undefined); }).catch((e: Error) => setError(e.message)), deps);
  useEffect(() => {
    void reload();
    if (!pollMs) return;
    const t = setInterval(() => void reload(), pollMs);
    return () => clearInterval(t);
  }, [reload, pollMs]);
  return { data, error, reload };
}

export const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`;
};
