import type { CSSProperties, ReactNode } from "react";

/** Approximate browser rendering of a UI spec. It is a design aid, not a Roblox renderer. */
export interface SpecNode { class: string; name: string; props?: Record<string, any>; children?: SpecNode[] }
interface Rect { w: number; h: number }
interface Box { x: number; y: number; w: number; h: number }

const ROUNDED = "ui-rounded, 'SF Pro Rounded', Nunito, system-ui, sans-serif";
const FONT: Record<string, string> = { FredokaOne: ROUNDED, Nunito: ROUNDED, Michroma: "Michroma, 'Avenir Next', sans-serif", RobotoMono: "ui-monospace, monospace", Code: "ui-monospace, monospace" };

const udim = (v: number[] | undefined, base: number) => (v ? v[0]! * base + v[1]! : 0);
const child = (n: SpecNode, cls: string) => n.children?.find((k) => k.class === cls)?.props;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const paint = (hex: string, alpha: number, tint = "#FFFFFF") => `rgba(${rgb(hex).map((c, i) => Math.round((c * rgb(tint)[i]!) / 255)).join(",")},${alpha})`;

function measure(n: SpecNode, parent: Rect): Box {
  const p = n.props ?? {};
  const s: number[] = p.Size ?? [0, 100, 0, 100];
  let w = s[0]! * parent.w + s[1]!, h = s[2]! * parent.h + s[3]!;
  const limit = child(n, "UISizeConstraint");
  if (limit) {
    w = Math.min(limit.MaxSize?.[0] ?? Infinity, Math.max(limit.MinSize?.[0] ?? 0, w));
    h = Math.min(limit.MaxSize?.[1] ?? Infinity, Math.max(limit.MinSize?.[1] ?? 0, h));
  }
  const aspect = child(n, "UIAspectRatioConstraint")?.AspectRatio as number | undefined;
  if (aspect && w > 0 && h > 0) [w, h] = w / aspect <= h ? [w, w / aspect] : [h * aspect, h];
  const pos: number[] = p.Position ?? [0, 0, 0, 0], anchor: number[] = p.AnchorPoint ?? [0, 0];
  return { x: pos[0]! * parent.w + pos[1]! - anchor[0]! * w, y: pos[2]! * parent.h + pos[3]! - anchor[1]! * h, w: Math.max(0, w), h: Math.max(0, h) };
}

/** Where UIListLayout / UIGridLayout put each sibling. */
function arrange(n: SpecNode, kids: SpecNode[], inner: Rect): Box[] {
  const listProps = child(n, "UIListLayout"), grid = child(n, "UIGridLayout");
  const align = (value: string | undefined, space: number) => (value === "Center" ? space / 2 : value === "Right" || value === "Bottom" ? space : 0);
  if (grid) {
    const w = udim(grid.CellSize?.slice(0, 2), inner.w), h = udim(grid.CellSize?.slice(2), inner.h);
    const gx = udim(grid.CellPadding?.slice(0, 2), inner.w), gy = udim(grid.CellPadding?.slice(2), inner.h);
    const perRow = Math.max(1, Math.floor((inner.w + gx) / (w + gx)));
    const left = align(grid.HorizontalAlignment, inner.w - (Math.min(perRow, kids.length) * (w + gx) - gx));
    return kids.map((_, i) => ({ x: left + (i % perRow) * (w + gx), y: Math.floor(i / perRow) * (h + gy), w, h }));
  }
  if (listProps) {
    const down = (listProps.FillDirection ?? "Vertical") === "Vertical";
    const gap = udim(listProps.Padding, down ? inner.h : inner.w);
    const sizes = kids.map((k) => measure(k, inner));
    const total = sizes.reduce((sum, b) => sum + (down ? b.h : b.w), 0) + gap * Math.max(0, kids.length - 1);
    let at = down ? align(listProps.VerticalAlignment, inner.h - total) : align(listProps.HorizontalAlignment, inner.w - total);
    return sizes.map((b) => {
      const box = down ? { ...b, x: align(listProps.HorizontalAlignment, inner.w - b.w), y: at } : { ...b, x: at, y: align(listProps.VerticalAlignment, inner.h - b.h) };
      at += (down ? b.h : b.w) + gap;
      return box;
    });
  }
  return kids.map((k) => measure(k, inner));
}

function render(n: SpecNode, box: Box, showHidden: boolean): ReactNode {
  const p = n.props ?? {};
  const hidden = p.Visible === false;
  if (hidden && !showHidden) return null;
  const isText = n.class.startsWith("Text");
  const alpha = 1 - (p.BackgroundTransparency ?? 0);
  const bg = p.BackgroundColor3 ?? "#A3A2A5";
  const gradient = child(n, "UIGradient");
  const stroke = child(n, "UIStroke");
  const textStroke = stroke && isText && (stroke.ApplyStrokeMode ?? "Contextual") === "Contextual";
  const radius = udim(child(n, "UICorner")?.CornerRadius, Math.min(box.w, box.h));

  const pad = child(n, "UIPadding") ?? {};
  const left = udim(pad.PaddingLeft, box.w), top = udim(pad.PaddingTop, box.h);
  const inner: Rect = { w: Math.max(0, box.w - left - udim(pad.PaddingRight, box.w)), h: Math.max(0, box.h - top - udim(pad.PaddingBottom, box.h)) };
  const flowing = child(n, "UIListLayout") || child(n, "UIGridLayout");
  const kids = (n.children ?? []).filter((k) => !k.class.startsWith("UI"));
  if (flowing) kids.sort((a, b) => (a.props?.LayoutOrder ?? 0) - (b.props?.LayoutOrder ?? 0));
  const boxes = arrange(n, kids, inner);

  const textValue: string = typeof p.Text === "string" ? p.Text : "";
  let size: number = p.TextSize ?? 14;
  if (p.TextScaled) {
    const max = child(n, "UITextSizeConstraint")?.MaxTextSize ?? 100;
    const length = Math.max(1, [...textValue].length);
    size = Math.max(8, Math.min(max, box.h * 0.85, p.TextWrapped ? Math.sqrt((box.w * box.h) / (length * 0.66)) : box.w / (length * 0.58)));
  }

  const style: CSSProperties = {
    position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, boxSizing: "border-box", zIndex: p.ZIndex ?? 1, rotate: p.Rotation ? `${p.Rotation}deg` : undefined,
    background: alpha <= 0 ? "transparent" : gradient
      ? `linear-gradient(${(gradient.Rotation ?? 0) + 90}deg, ${gradient.Color.map((k: { t: number; color: string }) => `${paint(k.color, alpha, bg)} ${k.t * 100}%`).join(", ")})`
      : paint(bg, alpha),
    borderRadius: radius,
    boxShadow: stroke && !textStroke ? `0 0 0 ${stroke.Thickness ?? 1}px ${paint(stroke.Color ?? "#000000", 1 - (stroke.Transparency ?? 0))}` : undefined,
    outline: hidden ? "1px dashed #888" : undefined, opacity: hidden ? 0.3 : 1,
    overflow: n.class === "ScrollingFrame" ? "auto" : p.ClipsDescendants ? "hidden" : "visible",
  };
  const label: CSSProperties = {
    position: "absolute", inset: 0, display: "flex", overflow: "hidden", lineHeight: 1.1, color: p.TextColor3 ?? "#000",
    fontSize: size, fontFamily: FONT[p.Font] ?? "Inter, system-ui, sans-serif", fontWeight: /Black|Bold|Fredoka/.test(p.Font ?? "") ? 800 : /Medium/.test(p.Font ?? "") ? 500 : 400,
    alignItems: p.TextYAlignment === "Top" ? "flex-start" : p.TextYAlignment === "Bottom" ? "flex-end" : "center",
    justifyContent: p.TextXAlignment === "Left" ? "flex-start" : p.TextXAlignment === "Right" ? "flex-end" : "center",
    textAlign: p.TextXAlignment === "Left" ? "left" : p.TextXAlignment === "Right" ? "right" : "center", whiteSpace: p.TextWrapped ? "normal" : "nowrap",
    WebkitTextStroke: textStroke ? `${(stroke!.Thickness ?? 1) * 1.5}px ${paint(stroke!.Color ?? "#000000", 1 - (stroke!.Transparency ?? 0))}` : undefined, paintOrder: "stroke fill",
  };
  return (
    <div key={n.name} style={style} title={`${n.class} “${n.name}”`}>
      {textValue && <span style={label}>{textValue}</span>}
      {!!kids.length && <div style={{ position: "absolute", left, top }}>{kids.map((k, i) => render(k, boxes[i]!, showHidden))}</div>}
    </div>
  );
}

export function UiPreview({ root, width, height, showHidden }: { root: SpecNode; width: number; height: number; showHidden: boolean }) {
  const rect = { w: width, h: height };
  return (
    <div style={{ position: "relative", isolation: "isolate", width, height, background: "linear-gradient(180deg,#7FB6E8 0%,#B8D8F0 55%,#6FA35A 55%,#4E7C3F 100%)", overflow: "hidden", borderRadius: 6 }} aria-label="UI preview">
      {(root.children ?? []).filter((k) => !k.class.startsWith("UI")).map((k) => render(k, measure(k, rect), showHidden))}
    </div>
  );
}
