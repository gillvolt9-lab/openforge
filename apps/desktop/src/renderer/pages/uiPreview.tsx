import type { CSSProperties, ReactNode } from "react";

/** Approximate browser rendering of a UI spec. It is a design aid, not a Roblox renderer. */
export interface SpecNode { class: string; name: string; props?: Record<string, any>; children?: SpecNode[] }
interface Rect { w: number; h: number }

const FONT: Record<string, string> = { Gotham: "Inter, sans-serif", GothamMedium: "Inter, sans-serif", GothamBold: "Inter, sans-serif", GothamBlack: "Inter, sans-serif", RobotoMono: "ui-monospace, monospace", Code: "ui-monospace, monospace" };
const hex = (c: string | undefined, fallback: string) => c ?? fallback;
const udim = (v: number[] | undefined, base: number) => (v ? v[0]! * base + v[1]! : 0);

function renderNode(n: SpecNode, parent: Rect, showHidden: boolean, flow?: { x: number; y: number }): ReactNode {
  const p = n.props ?? {};
  const size: number[] = p.Size ?? [0, 100, 0, 100];
  let w = size[0]! * parent.w + size[1]!;
  let h = size[2]! * parent.h + size[3]!;
  const kids = n.children ?? [];
  const aspect = kids.find((k) => k.class === "UIAspectRatioConstraint")?.props?.AspectRatio as number | undefined;
  if (aspect && w > 0) h = w / aspect;
  const pos: number[] = p.Position ?? [0, 0, 0, 0];
  const anchor: number[] = p.AnchorPoint ?? [0, 0];
  let x = pos[0]! * parent.w + pos[1]! - anchor[0]! * w;
  let y = pos[2]! * parent.h + pos[3]! - anchor[1]! * h;
  if (flow) { x = flow.x; y = flow.y; }
  const hidden = p.Visible === false;
  if (hidden && !showHidden) return null;
  const corner = kids.find((k) => k.class === "UICorner")?.props?.CornerRadius as number[] | undefined;
  const stroke = kids.find((k) => k.class === "UIStroke")?.props;
  const pad = kids.find((k) => k.class === "UIPadding")?.props ?? {};
  const pl = udim(pad.PaddingLeft, w), pr = udim(pad.PaddingRight, w), pt = udim(pad.PaddingTop, h), pb = udim(pad.PaddingBottom, h);
  const inner: Rect = { w: Math.max(0, w - pl - pr), h: Math.max(0, h - pt - pb) };
  const list = kids.find((k) => k.class === "UIListLayout")?.props;
  const grid = kids.find((k) => k.class === "UIGridLayout")?.props;
  const style: CSSProperties = {
    position: "absolute", left: x, top: y, width: Math.max(0, w), height: Math.max(0, h), boxSizing: "border-box",
    background: p.BackgroundTransparency === 1 ? "transparent" : hex(p.BackgroundColor3, n.class.startsWith("Text") || n.class.startsWith("Image") ? "#a3a2a5" : "#a3a2a5"),
    opacity: hidden ? 0.3 : 1 - (p.BackgroundTransparency && p.BackgroundTransparency < 1 ? 0 : 0),
    borderRadius: corner ? corner[0]! * Math.min(w, h) + corner[1]! : 0,
    outline: stroke ? `${stroke.Thickness ?? 1}px solid ${stroke.Color ?? "#000"}` : hidden ? "1px dashed #888" : undefined,
    outlineOffset: stroke ? -(stroke.Thickness ?? 1) : 0,
    overflow: p.ClipsDescendants ? "hidden" : "visible",
    color: p.TextColor3 ?? "#000", fontSize: p.TextSize ?? 14, fontFamily: FONT[p.Font] ?? "Inter, sans-serif", fontWeight: /Bold|Black/.test(p.Font ?? "") ? 700 : 400,
    display: "flex", alignItems: p.TextYAlignment === "Top" ? "flex-start" : p.TextYAlignment === "Bottom" ? "flex-end" : "center",
    justifyContent: p.TextXAlignment === "Left" ? "flex-start" : p.TextXAlignment === "Right" ? "flex-end" : "center", whiteSpace: p.TextWrapped ? "normal" : "nowrap",
  };
  // children: flow layouts position siblings automatically (approximation of UIListLayout / UIGridLayout)
  let cursor = { x: 0, y: 0 };
  const dirV = (list?.FillDirection ?? grid?.FillDirection ?? "Vertical") === "Vertical";
  const gap = list ? udim(list.Padding, dirV ? inner.h : inner.w) : 0;
  const cell: number[] | undefined = grid?.CellSize;
  const cellPad: number[] = grid?.CellPadding ?? [0, 0, 0, 0];
  const guiKids = kids.filter((k) => !k.class.startsWith("UI"));
  const rendered = guiKids
    .slice().sort((a, b) => (list || grid ? ((a.props?.LayoutOrder ?? 0) - (b.props?.LayoutOrder ?? 0)) : 0))
    .map((k, i) => {
      if (grid && cell) {
        const cw = cell[0]! * inner.w + cell[1]!, ch = cell[2]! * inner.h + cell[3]!;
        const gx = cellPad[0]! * inner.w + cellPad[1]!, gy = cellPad[2]! * inner.h + cellPad[3]!;
        const perRow = Math.max(1, Math.floor((inner.w + gx) / (cw + gx)));
        const f = { x: (i % perRow) * (cw + gx), y: Math.floor(i / perRow) * (ch + gy) };
        return <Slot key={k.name} dx={pl} dy={pt}>{renderNode({ ...k, props: { ...k.props, Size: [0, cw, 0, ch] } }, inner, showHidden, f)}</Slot>;
      }
      if (list) {
        const ks: number[] = k.props?.Size ?? [0, 100, 0, 100];
        const kw = ks[0]! * inner.w + ks[1]!, kh = ks[2]! * inner.h + ks[3]!;
        const f = { ...cursor };
        cursor = dirV ? { x: 0, y: cursor.y + kh + gap } : { x: cursor.x + kw + gap, y: 0 };
        return <Slot key={k.name} dx={pl} dy={pt}>{renderNode(k, inner, showHidden, f)}</Slot>;
      }
      return <Slot key={k.name} dx={pl} dy={pt}>{renderNode(k, inner, showHidden)}</Slot>;
    });
  return (
    <div key={n.name} style={style} title={`${n.class} “${n.name}”`}>
      {typeof p.Text === "string" && <span style={{ position: "relative", zIndex: 1, width: "100%", textAlign: "center", padding: "0 2px" }}>{p.Text}</span>}
      {rendered}
    </div>
  );
}

function Slot({ dx, dy, children }: { dx: number; dy: number; children: ReactNode }) {
  return <div style={{ position: "absolute", left: dx, top: dy }}>{children}</div>;
}

export function UiPreview({ root, width, height, showHidden }: { root: SpecNode; width: number; height: number; showHidden: boolean }) {
  const rect = { w: width, h: height };
  return (
    <div style={{ position: "relative", width, height, background: "linear-gradient(160deg,#2b3340,#1a1f27)", overflow: "hidden", borderRadius: 6 }} aria-label="UI preview">
      {(root.children ?? []).filter((k) => !k.class.startsWith("UI")).map((k) => renderNode(k, rect, showHidden))}
    </div>
  );
}
