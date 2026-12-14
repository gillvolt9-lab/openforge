import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Panel, useAsync } from "./ui";

/** Describe it in words; a configured text model drafts the spec, which is validated before it loads. */
export function Describe({ kind, placeholder, onSpec }: { kind: "ui" | "scene" | "animation"; placeholder: string; onSpec: (spec: any) => void }) {
  const models = useAsync(() => api.textModels(), []);
  const [text, setText] = useState("");
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [freeform, setFreeform] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string }>();
  useEffect(() => { const first = models.data?.[0]; if (first) setId((v) => v || first.id); }, [models.data]);
  const run = () => {
    setBusy(true); setNote(undefined);
    api.draftSpec(kind === "ui" && freeform ? "ui-freeform" : kind, text, id)
      .then((r) => { onSpec(JSON.parse(r.json)); setNote({ ok: true, message: `Drafted by ${r.model}. Review it before you save.` }); })
      .catch((e: Error) => setNote({ ok: false, message: e.message }))
      .finally(() => setBusy(false));
  };
  return (
    <Panel title="Describe it">
      {models.data && !models.data.length
        ? <p className="text-ink-400">Add a provider with a text model in Settings to draft this from a description. Editing by hand works without one.</p>
        : <div className="flex flex-wrap items-start gap-2">
            <textarea aria-label="Description" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={placeholder}
              className="min-w-[280px] flex-1 resize-none rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500" />
            <select aria-label="Text model" value={id} onChange={(e) => setId(e.target.value)} className="rounded border border-ink-600 bg-ink-700 px-2 py-1.5">
              {models.data?.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.model}</option>)}
            </select>
            {kind === "ui" && (
              <label className="flex items-center gap-1 self-center text-ink-300" title="Let the model lay out every element itself. Needs a strong model; designed screens look better with most.">
                <input type="checkbox" checked={freeform} onChange={(e) => setFreeform(e.target.checked)} />free layout
              </label>)}
            <Button kind="primary" disabled={busy || text.trim().length < 3 || !id} onClick={run}>{busy ? "Drafting…" : "Draft"}</Button>
          </div>}
      {note && <p role="status" className={`mt-2 whitespace-pre-wrap ${note.ok ? "text-gold-400" : "text-bad"}`}>{note.message}</p>}
    </Panel>
  );
}
