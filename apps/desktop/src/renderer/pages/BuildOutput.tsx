import { useState } from "react";
import { api } from "../api";
import { Button, Code, Panel } from "../ui";

/** Generate / copy / save controls shared by the Scene and Animation builders. */
export function BuildOutput({ kind, name, spec, note }: { kind: "scene" | "animation"; name: string; spec: unknown; note: string }) {
  const [res, setRes] = useState<{ ok: boolean; error?: string; script?: string; warnings?: string[] }>();
  const [msg, setMsg] = useState<string>();
  const [overwrite, setOverwrite] = useState(false);
  const json = JSON.stringify(spec, null, 2);
  const file = name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[^A-Za-z]+/, "") || kind;
  return (
    <Panel title="Output" right={<span className="flex items-center gap-2">
      <Button kind="primary" onClick={() => void api.buildGenerate(kind, json).then(setRes)}>Generate Luau</Button>
      <label className="flex items-center gap-1 text-ink-300"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />overwrite</label>
      <Button onClick={() => void api.buildSave(kind, file, json, overwrite).then((w) => setMsg(`Saved ${w.join(", ")}`)).catch((e: Error) => setMsg(e.message))}>Save to project</Button>
    </span>}>
      <p className="text-ink-300">{note}</p>
      {msg && <p className="mt-2 text-gold-400">{msg}</p>}
      {res && !res.ok && <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-bad">{res.error}</pre>}
      {res?.warnings?.map((w) => <p key={w} className="mt-1 text-gold-400">⚠ {w}</p>)}
      {res?.script && <div className="mt-3 max-h-80 overflow-auto"><Button onClick={() => void navigator.clipboard.writeText(res.script!)}>Copy</Button><Code>{res.script}</Code></div>}
    </Panel>
  );
}
