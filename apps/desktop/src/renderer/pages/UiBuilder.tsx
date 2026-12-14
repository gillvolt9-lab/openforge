import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { UiResult } from "../../shared/api";
import { Button, Code, Page, Panel, Pill } from "../ui";
import { Describe } from "../describe";
import { UiPreview, type SpecNode } from "./uiPreview";

const SCREENS = { shop: "Shop", inventory: "Inventory", rewards: "Daily rewards", battlepass: "Battle pass", quests: "Quests", levels: "Level select", reveal: "Reward reveal", settings: "Settings", leaderboard: "Leaderboard", dialog: "Pop-up dialog", toast: "Notification", menu: "Main menu", hud: "HUD" };
const THEMES = ["midnight", "gold", "neon", "candy", "forest", "light"];
const select = "rounded border border-ink-600 bg-ink-700 px-1.5 py-1 text-ink-100";
const VIEWPORTS = { "Phone 390×844": [390, 844], "Tablet 820×1180": [820, 1180], "Desktop 1280×720": [1280, 720] } as const;

export function UiBuilder() {
  const [text, setText] = useState("");
  const [res, setRes] = useState<UiResult>();
  const [gen, setGen] = useState<UiResult>();
  const [vp, setVp] = useState<keyof typeof VIEWPORTS>("Desktop 1280×720");
  const [showHidden, setShowHidden] = useState(true);
  const [name, setName] = useState("MyGui");
  const [overwrite, setOverwrite] = useState(false);
  const [msg, setMsg] = useState<string>();
  const [screen, setScreen] = useState("shop");
  const [theme, setTheme] = useState("midnight");
  const design = (s: string, t: string) => { setScreen(s); setTheme(t); setGen(undefined); void api.uiDesign(s, t).then(setText); };
  useEffect(() => design("shop", "midnight"), []);
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => void api.uiValidate(text).then(setRes), 250);
    return () => clearTimeout(t);
  }, [text]);
  const root = useMemo<SpecNode | null>(() => { try { return res?.ok ? (JSON.parse(text).root as SpecNode) : null; } catch { return null; } }, [res, text]);
  const [w, h] = VIEWPORTS[vp];
  const scale = Math.min(1, 430 / w);

  return (
    <Page title="UI Builder" subtitle="Structured UI spec → validated → real Roblox instances via generated Luau"
      actions={<>
        <label className="flex items-center gap-1 text-ink-300">Screen<select aria-label="Screen template" value={screen} onChange={(e) => design(e.target.value, theme)} className={select}>{Object.entries(SCREENS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="flex items-center gap-1 text-ink-300">Theme<select aria-label="Screen theme" value={theme} onChange={(e) => design(screen, e.target.value)} className={select}>{THEMES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <Button kind="primary" disabled={!res?.ok} onClick={() => void api.uiGenerate(text).then(setGen)}>Generate Luau</Button></>}>
      <div className="mb-4"><Describe kind="ui" placeholder="A dark shop screen with a gold title, three item cards with buy buttons and a close button" onSpec={(spec) => { setText(JSON.stringify(spec, null, 2)); setGen(undefined); }} /></div>
      <div className="grid grid-cols-2 gap-4">
        <Panel title="Spec (JSON)" right={res ? <Pill tone={res.ok ? "ok" : "bad"}>{res.ok ? `valid · ${res.nodeCount} nodes` : "invalid"}</Pill> : null}>
          <textarea aria-label="UI spec JSON" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
            className="h-[360px] w-full resize-none rounded border border-ink-600 bg-ink-950 p-2 font-mono text-[11.5px] outline-none focus:border-gold-500" />
          {res && !res.ok && <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-bad">{res.error}</pre>}
          {res?.ok && (res.warnings?.length ?? 0) > 0 && (
            <ul className="mt-2 space-y-1">{res.warnings!.map((x, i) => <li key={i} className="text-gold-400">⚠ <b>{x.node}</b>: {x.message}</li>)}</ul>)}
        </Panel>
        <Panel title="Preview (approximation)" right={
          <span className="flex items-center gap-3">
            <label className="flex items-center gap-1 text-ink-300"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />hidden</label>
            <select aria-label="Viewport" value={vp} onChange={(e) => setVp(e.target.value as keyof typeof VIEWPORTS)} className="rounded border border-ink-600 bg-ink-700 px-1.5 py-0.5">{Object.keys(VIEWPORTS).map((k) => <option key={k}>{k}</option>)}</select>
          </span>}>
          <div style={{ width: w * scale, height: Math.min(h, 520 / scale) * scale, overflow: "hidden" }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: w, height: Math.min(h, 520 / scale) }}>
              {root ? <UiPreview root={root} width={w} height={Math.min(h, 520 / scale)} showHidden={showHidden} /> : <p className="p-4 text-ink-400">Fix the spec errors to see a preview.</p>}
            </div>
          </div>
          <p className="mt-2 text-ink-400">Layouts, padding, corners, strokes and aspect ratio are approximated; Roblox is the source of truth.</p>
        </Panel>
      </div>
      {gen && (
        <div className="mt-4 space-y-4">
          {!gen.ok ? <p className="text-bad">{gen.error}</p> : (
            <>
              <Panel title="Save to project" right={<span className="flex items-center gap-2">
                <input aria-label="Spec name" value={name} onChange={(e) => setName(e.target.value)} className="w-32 rounded border border-ink-600 bg-ink-950 px-2 py-1" />
                <label className="flex items-center gap-1 text-ink-300"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />overwrite</label>
                <Button onClick={() => void api.uiSave(name, text, overwrite).then((w) => setMsg(`Saved: ${w.join(", ")}`)).catch((e: Error) => setMsg(e.message))}>Save</Button></span>}>
                <p className="text-ink-300">Run <code className="font-mono">buildScript</code> in Roblox Studio (for example with the official Roblox Studio MCP’s <code className="font-mono">execute_luau</code> in Edit mode). It builds detached first, then replaces any existing <code className="font-mono">{name}</code> in StarterGui.</p>
                {msg && <p className="mt-2 text-gold-400">{msg}</p>}
              </Panel>
              <Panel title="buildScript"><Code>{gen.buildScript}</Code></Panel>
              {gen.runtimeScript && <Panel title="runtime LocalScript (embedded in buildScript)"><Code>{gen.runtimeScript}</Code></Panel>}
            </>)}
        </div>)}
    </Page>
  );
}
