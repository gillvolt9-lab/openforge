import { useEffect, useState } from "react";
import { api } from "../api";
import { Button, Empty, Panel, useAsync } from "../ui";

const KINDS = ["style", "character", "building", "ui", "material", "icon", "other"] as const;
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

function RefThumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { void api.refThumb(id).then(setSrc); }, [id]);
  return src ? <img src={src} alt="reference" className="h-24 w-24 rounded border border-ink-700 object-cover" /> : <div className="h-24 w-24 rounded bg-ink-700" />;
}

export function VisualProfilePanel() {
  const p = useAsync(() => api.getProfile(), []);
  const [summary, setSummary] = useState("");
  const [palette, setPalette] = useState("");
  const [rules, setRules] = useState("");
  const [neg, setNeg] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("style");
  const [tags, setTags] = useState("");
  const [msg, setMsg] = useState<string>();
  useEffect(() => {
    if (!p.data) return;
    setSummary(p.data.summary); setPalette(p.data.palette.map((c) => `${c.name} ${c.hex} ${c.role}`.trim()).join("\n"));
    setRules(p.data.uiRules.join("\n")); setNeg(p.data.negativeConstraints.join("\n"));
  }, [p.data?.version]);
  const save = () => {
    const parsed = lines(palette).map((l) => { const m = /^(.+?)\s+(#[0-9a-fA-F]{6})\s*(.*)$/.exec(l); if (!m) throw new Error(`Palette line "${l}" must look like: Gold #D4A24C accent`); return { name: m[1]!, hex: m[2]!, role: m[3] ?? "" }; });
    return api.updateProfile({ summary, palette: parsed, uiRules: lines(rules), negativeConstraints: lines(neg) });
  };
  const field = "w-full rounded border border-ink-600 bg-ink-950 p-2 outline-none focus:border-gold-500";
  return (
    <Panel title={`Visual profile${p.data ? ` · v${p.data.version}` : ""}`} right={<Button kind="primary" onClick={() => { try { void save().then(() => { setMsg("Saved."); void p.reload(); }).catch((e: Error) => setMsg(e.message)); } catch (e) { setMsg((e as Error).message); } }}>Save profile</Button>}>
      <p className="mb-3 text-ink-300">Applied automatically to generation prompts for this project only. Every save creates a new version.</p>
      {msg && <p className="mb-2 text-gold-400">{msg}</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-ink-300">Summary<textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} className={field} placeholder="Dark charcoal surfaces with subtle gold accents…" /></label>
        <label className="text-ink-300">Palette (one per line: name #RRGGBB role)<textarea value={palette} onChange={(e) => setPalette(e.target.value)} rows={3} className={`${field} font-mono`} placeholder="Gold #D4A24C accent" /></label>
        <label className="text-ink-300">UI rules (one per line)<textarea value={rules} onChange={(e) => setRules(e.target.value)} rows={3} className={field} /></label>
        <label className="text-ink-300">Negative constraints (one per line)<textarea value={neg} onChange={(e) => setNeg(e.target.value)} rows={3} className={field} placeholder="neon colours&#10;cartoon outlines" /></label>
      </div>
      <h3 className="mb-2 mt-4 text-[11px] font-medium uppercase tracking-wider text-ink-300">References</h3>
      <div className="mb-3 flex items-center gap-2">
        <select aria-label="Reference kind" value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])} className="rounded border border-ink-600 bg-ink-700 px-2 py-1.5">{KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        <input aria-label="Reference tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tags, comma separated" className="w-56 rounded border border-ink-600 bg-ink-950 px-2 py-1.5 outline-none focus:border-gold-500" />
        <Button onClick={() => void api.addReference(kind, tags.split(",").map((t) => t.trim()).filter(Boolean), "").then(() => { setTags(""); void p.reload(); }).catch((e: Error) => setMsg(e.message))}>Add image…</Button>
      </div>
      {!p.data?.references.length ? <Empty>No references yet.</Empty> : (
        <div className="flex flex-wrap gap-3">{p.data.references.map((r) => (
          <figure key={r.id} className="w-24"><RefThumb id={r.id} /><figcaption className="mt-1 text-[11px] text-ink-400">{r.kind} · {r.tags.join(", ") || "no tags"}</figcaption>
            <button className="text-[11px] text-bad hover:underline" onClick={() => void api.removeReference(r.id).then(p.reload)}>remove</button></figure>))}</div>)}
    </Panel>
  );
}
