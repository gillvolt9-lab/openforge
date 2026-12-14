/**
 * Designed screens: the caller (a person, a model or an agent) supplies content; this file owns the
 * layout and the styling, so the result is consistent whichever model wrote the words.
 *
 * Roblox gotcha this relies on: UIGradient multiplies the object it sits on, text included. So gradient
 * surfaces are white, carry no text of their own, and put their labels in child TextLabels.
 */
import { z } from "zod";
import { drawnIcon } from "./icons.js";
import { FONTS } from "./props.js";
import { validateSpec, type UiNode, type UiSpec } from "./schema.js";

export const SCREENS = ["toast", "shop", "inventory", "rewards", "battlepass", "quests", "levels", "reveal", "settings", "leaderboard", "dialog", "menu", "hud"] as const;
export type Screen = (typeof SCREENS)[number];
export const THEME_NAMES = ["midnight", "gold", "neon", "candy", "forest", "light"] as const;
type ThemeName = (typeof THEME_NAMES)[number];
const RARITIES = ["common", "rare", "epic", "legendary"] as const;

// Roblox draws newer emoji (the U+1FA70 block, seen in Studio with the coin) as empty boxes.
const drawable = (s: string) => s.replace(/\u{1FA99}/gu, "💰").replace(/[\u{1FA70}-\u{1FAFF}]/gu, "✨");
const words = (max: number) => z.coerce.string().transform((s) => drawable(s).slice(0, max));
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "colours are #RRGGBB");
/** One shape of a hand-drawn icon, in percent of the icon box, centred on (x, y). */
const Art = z.object({
  x: z.number().min(0).max(100), y: z.number().min(0).max(100), w: z.number().min(1).max(100), h: z.number().min(1).max(100),
  color: hexColor.optional(), round: z.number().min(0).max(0.5).optional(), rotate: z.number().min(-360).max(360).optional(),
  line: z.number().min(0).max(8).optional(), ring: z.number().min(1).max(20).optional(), text: z.string().max(3).optional(),
}).strict();

/** Lenient on purpose: an unknown or bad style value is ignored, and `used` shows what was applied. */
const option = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
const Style = z.object({
  /** chunky: thick outlines and hard shine, as games draw. clean: thin borders and soft gradients. */
  look: option(z.enum(["chunky", "clean"])),
  header: option(z.enum(["ribbon", "bar", "plain"])),
  corners: option(z.enum(["sharp", "round", "pill"])),
  /** shop, inventory and rewards: cards, rows, or one hero item above the cards. */
  layout: option(z.enum(["grid", "list", "feature"])),
  motion: option(z.enum(["lively", "calm", "none"])),
  colors: option(z.object({ panel: option(hexColor), card: option(hexColor), text: option(hexColor), muted: option(hexColor), outline: option(hexColor), backdrop: option(hexColor) })),
  titleFont: option(z.enum(FONTS)),
  bodyFont: option(z.enum(FONTS)),
});

const Item = z.object({
  /** Draw your own icon instead of naming one. */
  art: z.array(Art).min(1).max(16).optional(),
  name: words(40),
  detail: words(90).optional(),
  price: words(12).optional(),
  value: words(16).optional(),
  icon: words(200).optional(),
  rarity: z.enum(RARITIES).optional().catch(undefined),
  /** Short ribbon such as NEW, -50% or HOT. */
  badge: words(10).optional(),
  progress: z.number().min(0).max(1).optional().catch(undefined),
});
const Button = z.object({ label: words(24), style: z.enum(["primary", "secondary", "danger"]).optional().catch(undefined) });

export const Brief = z.object({
  screen: z.enum(SCREENS),
  title: words(40),
  subtitle: words(120).optional(),
  /** Omit to have one picked from the title, so different screens do not all look alike. */
  theme: z.enum(THEME_NAMES).optional().catch(undefined),
  style: Style.optional().catch(undefined),
  /** Change to get a different header, corners and theme for the same content. */
  seed: z.number().int().optional().catch(undefined),
  /** Exact control: change or remove any generated element by name. */
  overrides: z.array(z.object({ name: z.string(), props: z.record(z.string(), z.unknown()).optional(), remove: z.boolean().optional() }).strict()).max(60).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().catch(undefined),
  currency: words(16).optional(),
  /** Overall bar on the battle pass, 0 to 1. */
  progress: z.number().min(0).max(1).optional().catch(undefined),
  items: z.array(Item).max(24).default([]),
  buttons: z.array(Button).max(5).default([]),
}).superRefine((b, ctx) => {
  const need = (path: "items" | "buttons") => ctx.addIssue({ code: "custom", path: [path], message: `a ${b.screen} screen needs at least one entry` });
  if (["shop", "inventory", "rewards", "battlepass", "quests", "levels", "reveal", "settings", "leaderboard"].includes(b.screen) && !b.items.length) need("items");
  if ((b.screen === "menu" || b.screen === "dialog") && !b.buttons.length) need("buttons");
  if (b.screen === "hud" && !b.items.length && !b.buttons.length) need("items");
});
export type Brief = z.infer<typeof Brief>;
type Item = z.infer<typeof Item>;

interface Theme {
  dim: string; panel: [string, string]; card: [string, string]; line: string;
  text: string; muted: string; accent: [string, string]; onAccent: string;
  title: string; body: string; bold: string;
}

type Look = { ink: string; chunky: boolean; radius: number };
/** Set at the start of each designScreen call, which runs synchronously. */
let look: Look = { ink: "#14101F", chunky: true, radius: 1 };

const THEMES: Record<ThemeName, Theme> = {
  midnight: { dim: "#05070D", panel: ["#1E2536", "#121724"], card: ["#2A3350", "#1D243A"], line: "#3D4A72", text: "#F4F6FF", muted: "#9AA6C8", accent: ["#5B8CFF", "#3B63E0"], onAccent: "#FFFFFF", title: "GothamBlack", body: "GothamMedium", bold: "GothamBold" },
  gold: { dim: "#070605", panel: ["#24211C", "#131210"], card: ["#322D24", "#211E18"], line: "#6B5A33", text: "#FFF6E0", muted: "#B9AA88", accent: ["#F5C451", "#C8912A"], onAccent: "#231803", title: "GothamBlack", body: "GothamMedium", bold: "GothamBold" },
  neon: { dim: "#06030F", panel: ["#1B1033", "#0C0818"], card: ["#291A4A", "#170F2C"], line: "#7A3CFF", text: "#F2ECFF", muted: "#A897D6", accent: ["#22E3D0", "#0FA6C4"], onAccent: "#04161C", title: "Michroma", body: "GothamMedium", bold: "GothamBold" },
  candy: { dim: "#3A1D3D", panel: ["#FFF3FA", "#FFE1F0"], card: ["#FFFFFF", "#FFF0F7"], line: "#FF9CCB", text: "#4A1E4E", muted: "#8A5C8E", accent: ["#FF6FAE", "#EC3F8C"], onAccent: "#FFFFFF", title: "FredokaOne", body: "Nunito", bold: "FredokaOne" },
  forest: { dim: "#050A07", panel: ["#1D2E22", "#111C15"], card: ["#2A4031", "#1C2C21"], line: "#557A52", text: "#F0F7E8", muted: "#A6BC9C", accent: ["#FFB03A", "#E3801C"], onAccent: "#2A1602", title: "GothamBlack", body: "GothamMedium", bold: "GothamBold" },
  light: { dim: "#1B2233", panel: ["#FFFFFF", "#EEF1F8"], card: ["#FFFFFF", "#F6F7FB"], line: "#D5DAE8", text: "#161B2B", muted: "#616A84", accent: ["#3D6BFF", "#2A4FD1"], onAccent: "#FFFFFF", title: "GothamBlack", body: "GothamMedium", bold: "GothamBold" },
};

const RARITY: Record<(typeof RARITIES)[number], [string, string]> = {
  common: ["#8E9AAF", "#5F6B82"], rare: ["#4FA8FF", "#2563C9"], epic: ["#C270FF", "#7B2FD0"], legendary: ["#FFC94D", "#E07B12"],
};

/** Multiply a #RRGGBB colour towards black (f < 1) or white (f > 1). */
export function shade(hex: string, f: number): string {
  return "#" + [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(Math.max(0, Math.min(255, f <= 1 ? c * f : c + (255 - c) * (f - 1)))).toString(16).padStart(2, "0");
  }).join("").toUpperCase();
}

type Props = Record<string, unknown>;
const node = (cls: string, name: string, props: Props = {}, children: UiNode[] = []): UiNode => ({ class: cls, name, props, children });
/** Attach motion to a node (played by the generated script). */
const motion = (n: UiNode, ...animate: NonNullable<UiNode["animate"]>): UiNode => ({ ...n, animate: [...(n.animate ?? []), ...animate] });
/** Cards cascade in, one shortly after another. */
const cascade = (order: number) => ({ type: "pop" as const, delay: Math.round(Math.min(0.6, 0.08 + order * 0.045) * 1000) / 1000 });
const corner = (name: string, px: number) => node("UICorner", `${name}Corner`, { CornerRadius: [0, px >= 999 ? px : Math.round(px * look.radius)] });
/** A thick dark edge, as games draw it. */
const outline = (name: string, thickness = 3) => stroke(name, look.ink, look.chunky ? thickness : 1.5);
const stroke = (name: string, color: string, thickness = 1.5, extra: Props = {}) => node("UIStroke", `${name}Stroke`, { Color: color, Thickness: thickness, ApplyStrokeMode: "Border", ...extra });
// a hard-edged gloss band reads as painted game art; a smooth fade reads as a web page
const gradient = (name: string, [top, bottom]: [string, string]) => node("UIGradient", `${name}Gradient`, { Rotation: 90, Color: look.chunky
  ? [{ t: 0, color: shade(top, 1.12) }, { t: 0.46, color: top }, { t: 0.48, color: bottom }, { t: 1, color: bottom }]
  : [{ t: 0, color: top }, { t: 1, color: bottom }] });
const pad = (name: string, x: number, y = x) => node("UIPadding", `${name}Padding`, { PaddingLeft: [0, x], PaddingRight: [0, x], PaddingTop: [0, y], PaddingBottom: [0, y] });
const list = (name: string, props: Props) => node("UIListLayout", `${name}List`, { SortOrder: "LayoutOrder", ...props });
const clear = (name: string, props: Props, children: UiNode[] = []) => node("Frame", name, { BackgroundTransparency: 1, BorderSizePixel: 0, ...props }, children);

/** A gradient surface with rounded corners. */
function surface(name: string, colors: [string, string], radius: number, props: Props, children: UiNode[] = []): UiNode {
  return node("Frame", name, { BackgroundColor3: "#FFFFFF", BorderSizePixel: 0, ...props }, [corner(name, radius), gradient(name, colors), ...children]);
}

/** Text that shrinks to fit, never above `size`. `outline` adds a stroke around the glyphs. */
const isLight = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0) > 560;

function text(name: string, value: string, size: number, color: string, font: string, props: Props = {}, edge?: string): UiNode {
  return node("TextLabel", name, { Text: value, TextSize: size, TextColor3: color, Font: font, BackgroundTransparency: 1, BorderSizePixel: 0, TextScaled: true, TextWrapped: true, ...props }, [
    node("UITextSizeConstraint", `${name}Limit`, { MinTextSize: Math.min(size, 11), MaxTextSize: size }),
    // light lettering gets the dark edge; dark lettering on a light surface does not need one
    ...(edge || (look.chunky && isLight(color) && size >= 15) ? [node("UIStroke", `${name}Outline`, { Color: edge ?? look.ink, Thickness: size >= 24 ? 3 : 2, ApplyStrokeMode: "Contextual" })] : []),
  ]);
}

/** A small ribbon in the top left corner of a card. */
const ribbon = (name: string, c: Ctx, label: string | undefined): UiNode[] => (label ? [surface(`${name}Ribbon`, ["#FF5D6C", "#D92D4A"], 7, { Size: [0, 58, 0, 22], Position: [0, -5, 0, -5], ZIndex: 6, Rotation: -8 }, [
  stroke(`${name}Ribbon`, "#FFFFFF", 1.5, { Transparency: 0.4 }),
  text(`${name}RibbonText`, label, 13, "#FFFFFF", c.theme.bold, { Size: [1, -8, 1, -4], Position: [0, 4, 0, 2], ZIndex: 7 }),
])] : []);

/** Sweep light across a button's face, to draw the eye to what can be claimed. */
const shining = (on: boolean, holder: UiNode): UiNode => (on ? { ...holder, children: holder.children!.map((k) => (k.class === "TextButton" ? motion(k, { type: "shine", delay: 1.1 }) : k)) } : holder);
/** A buy button showing a drawn coin beside the price. */
function priced(name: string, c: Ctx, item: Item, holder: Props): UiNode {
  const made = button(name, item.price ?? "Get", accentOf(c), c.theme.onAccent, c.theme.bold, holder, [{ do: "custom", name: `Buy_${identifier(item.name)}` }]);
  if (!item.price) return made;
  const coin = node("Frame", `${name}Coin`, { BackgroundTransparency: 1, Size: [0, 26, 0, 26], Position: [0, 9, 0.5, -13], ZIndex: 3 }, [drawnIcon(`${name}CoinArt`, "token", look.ink)!]);
  // the number sits to the right of the coin instead of under it
  const shifted = (k: UiNode) => (k.class === "TextLabel" ? { ...k, props: { ...k.props, Size: [1, -44, 1, -6], Position: [0, 36, 0, 3] } } : k);
  return { ...made, children: made.children!.map((k) => (k.class === "TextButton" ? { ...k, children: [...k.children!.map(shifted), coin] } : k)) };
}
const identifier = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 30) || "Item";

/** A raised button: a darker edge underneath and a face that sinks when pressed. */
function button(name: string, label: string, colors: [string, string], ink: string, font: string, holder: Props, action: UiNode["onActivated"], size = 18): UiNode {
  const face: UiNode = {
    class: "TextButton", name,
    props: { Text: "", TextSize: 14, Font: font, AutoButtonColor: false, BackgroundColor3: "#EBEBEB", BorderSizePixel: 0, Size: [1, 0, 1, -5], Position: [0, 0, 0, 0] },
    interactions: { hover: { BackgroundColor3: "#FFFFFF" }, press: { Position: [0, 0, 0, 4] }, tweenSeconds: 0.08, grow: 1.04 },
    onActivated: action,
    children: [corner(name, 9), outline(name), gradient(name, colors), text(`${name}Label`, label, size, ink, font, { Size: [1, -12, 1, -6], Position: [0, 6, 0, 3] })],
  };
  return clear(`${name}Holder`, holder, [
    node("Frame", `${name}Edge`, { BackgroundColor3: shade(colors[1], 0.55), BorderSizePixel: 0, Size: [1, 0, 1, -5], Position: [0, 0, 0, 5] }, [corner(`${name}Edge`, 9), outline(`${name}Edge`)]),
    face,
  ]);
}

/** Emoji (or an uploaded image id) on a coloured tile. */
function iconTile(name: string, item: Item, fallback: string, props: Props): UiNode {
  const colors = RARITY[item.rarity ?? "common"];
  const icon = item.icon ?? "";
  const drawn = drawnIcon(`${name}Art`, icon || fallback, look.ink, item.art);
  const art = drawn ?? (/^rbxassetid:\/\/\d+$/.test(icon)
    ? node("ImageLabel", `${name}Art`, { Image: icon, ScaleType: "Fit", BackgroundTransparency: 1, Size: [0.8, 0, 0.8, 0], Position: [0.1, 0, 0.1, 0], ZIndex: 2 })
    : text(`${name}Art`, [...(icon || fallback)].slice(0, 2).join(""), 100, "#FFFFFF", "GothamBold", { Size: [0.8, 0, 0.8, 0], Position: [0.1, 0, 0.1, 0], ZIndex: 2 }));
  const disc = item.rarity === "legendary" ? [node("Frame", `${name}Disc`, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.86, 0, 0.86, 0], BackgroundColor3: "#000000", BackgroundTransparency: 0.7, BorderSizePixel: 0 }, [
    corner(`${name}Disc`, 999), node("UIAspectRatioConstraint", `${name}DiscShape`, { AspectRatio: 1 }),
  ])] : [];
  const tile = surface(name, colors, 10, props, [outline(name), ...disc, art]);
  return item.rarity === "legendary" ? motion(tile, { type: "shine", delay: 0.9 }) : tile;
}

interface Ctx { brief: Brief; theme: Theme; header: "ribbon" | "bar" | "plain"; layout: "grid" | "list" | "feature" }
const accentOf = ({ brief, theme }: Ctx): [string, string] => (brief.accent ? [shade(brief.accent, 1.15), shade(brief.accent, 0.82)] : theme.accent);
const styleColors = (c: Ctx, style: string | undefined): { colors: [string, string]; ink: string } =>
  style === "danger" ? { colors: ["#FF6B6B", "#D63A3A"], ink: "#FFFFFF" }
  : style === "secondary" ? { colors: [shade(c.theme.card[0], 1.12), c.theme.card[1]], ink: c.theme.text }
  : { colors: accentOf(c), ink: c.theme.onAccent };

function pill(name: string, value: string, c: Ctx, props: Props): UiNode {
  return surface(name, c.theme.card, 999, props, [
    outline(name),
    node("Frame", `${name}Coin`, { BackgroundTransparency: 1, Size: [0, 34, 0, 34], Position: [0, 3, 0.5, -17] }, [drawnIcon(`${name}CoinArt`, "coin", look.ink)!]),
    motion(text(`${name}Text`, value, 19, c.theme.text, c.theme.title, { Size: [1, -48, 1, -10], Position: [0, 40, 0, 5] }), { type: "countup", delay: 0.2 }),
  ]);
}

/** A centred window: title bar, optional currency, close button and a body. */
function windowed(c: Ctx, maxW: number, limitH: number, contentH: number, body: UiNode): UiNode {
  const { theme, brief } = c;
  const top = (brief.subtitle || brief.currency ? 76 : 44) + (c.header === "ribbon" ? 0 : 24);
  const maxH = Math.max(240, Math.min(limitH, top + 16 + contentH));
  const [light, dark] = accentOf(c);
  const tail = (name: string, x: number, offset: number) => node("Frame", name, { AnchorPoint: [0.5, 0.5], Position: [x, offset, 0, 12], Size: [0, 34, 0, 34], Rotation: 45, BackgroundColor3: shade(dark, 0.72), BorderSizePixel: 0 }, [outline(name)]);
  const heading = (x: "Left" | "Center", props: Props) => text("Title", brief.title, 30, look.chunky ? "#FFFFFF" : theme.text, theme.title, { TextXAlignment: x, ...props }, look.chunky ? look.ink : undefined);
  const banner = c.header === "bar"
    ? surface("Banner", [light, dark], 12, { Size: [1, -12, 0, 50], Position: [0, 6, 0, 6], ZIndex: 5 }, [outline("Banner"), heading("Left", { Size: [1, -90, 1, -12], Position: [0, 16, 0, 6] })])
    : c.header === "plain"
      ? clear("Banner", { Size: [1, -100, 0, 46], Position: [0, 20, 0, 8], ZIndex: 5 }, [heading("Left", { Size: [1, 0, 1, -8], Position: [0, 0, 0, 4] })])
      : clear("Banner", { AnchorPoint: [0.5, 0], Position: [0.5, 0, 0, -24], Size: [0.62, 0, 0, 58], ZIndex: 5 }, [
    node("UISizeConstraint", "BannerLimit", { MinSize: [200, 58], MaxSize: [380, 58] }),
    tail("TailLeft", 0, 6), tail("TailRight", 1, -6),
    surface("Ribbon", [light, dark], 12, { Size: [1, 0, 1, 0], ZIndex: 2 }, [
      outline("Ribbon", 4),
      text("Title", brief.title, 30, "#FFFFFF", theme.title, { Size: [1, -24, 1, -14], Position: [0, 12, 0, 7] }, look.ink),
    ]),
  ]);
  const close = button("Close", "X", ["#FF6B6B", "#D63A3A"], "#FFFFFF", theme.title, { AnchorPoint: [0.5, 0.5], Size: [0, 46, 0, 50], Position: [1, -8, 0, 8], ZIndex: 8 }, [{ do: "hide", target: "Root" }], 24);
  const header = clear("Header", { Size: [1, -32, 0, top - (c.header === "ribbon" ? 28 : 52)], Position: [0, 16, 0, c.header === "ribbon" ? 38 : 60] }, [
    ...(brief.subtitle ? [text("Subtitle", brief.subtitle, 16, theme.muted, theme.bold, { Size: [1, brief.currency ? -150 : 0, 0, 24], Position: [0, 4, 0, 8], TextXAlignment: brief.currency ? "Left" : "Center" })] : []),
    ...(brief.currency ? [pill("Currency", brief.currency, c, { Size: [0, 138, 0, 40], Position: [1, -138, 0, 0] })] : []),
  ]);
  const placed: UiNode = { ...body, props: { ...body.props, Position: [0, 16, 0, top], Size: [1, -32, 1, -(top + 16)] } };
  return motion(node("Frame", "Root", { Size: [1, 0, 1, 0], BackgroundColor3: theme.dim, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, [
    motion(node("Frame", "Shadow", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 14], Size: [0.92, 0, 0.82, 0], BackgroundColor3: "#000000", BackgroundTransparency: 0.55, BorderSizePixel: 0 }, [
      node("UISizeConstraint", "ShadowLimit", { MinSize: [300, 240], MaxSize: [maxW, maxH] }), corner("Shadow", 22),
    ]), { type: "pop" }),
    motion(surface("Panel", theme.panel, 18, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.92, 0, 0.82, 0], ZIndex: 2 }, [
      node("UISizeConstraint", "PanelLimit", { MinSize: [300, 240], MaxSize: [maxW, maxH] }),
      outline("Panel", 5), header, placed, banner, close,
    ]), { type: "pop" }),
  ]), { type: "fade" });
}

const scroller = (layout: UiNode[]): UiNode => node("ScrollingFrame", "Body", {
  BackgroundTransparency: 1, BorderSizePixel: 0, CanvasSize: [0, 0, 0, 0], AutomaticCanvasSize: "Y", ScrollingDirection: "Y", ScrollBarThickness: 6,
}, [pad("Body", 6), ...layout]);

const grid = (w: number, h: number, cards: UiNode[]) => scroller([
  node("UIGridLayout", "BodyGrid", { CellSize: [0, w, 0, h], CellPadding: [0, 14, 0, 14], HorizontalAlignment: "Center", SortOrder: "LayoutOrder" }), ...cards,
]);
const rows = (entries: UiNode[]) => scroller([list("Body", { Padding: [0, 10] }), ...entries]);
const listHeight = (n: number, h: number) => n * (h + 10) + 2;
/** Height of a grid of `n` cells inside a window `maxW` wide (16px margins, 6px padding, 14px gaps). */
const gridHeight = (n: number, w: number, h: number, maxW: number) => Math.ceil(n / Math.floor((maxW - 44 + 14) / (w + 14))) * (h + 14) - 2;

function card(name: string, order: number, c: Ctx, edge: string, children: UiNode[]): UiNode {
  const inner = node("Frame", `${name}Trim`, { BackgroundTransparency: 1, Size: [1, -6, 1, -6], Position: [0, 3, 0, 3] }, [corner(`${name}Trim`, 8), stroke(`${name}Trim`, edge, 2)]);
  return motion(surface(name, c.theme.card, 11, { LayoutOrder: order }, [outline(name), inner, ...children]), cascade(order));
}
const edgeOf = (c: Ctx, item: Item) => (item.rarity && item.rarity !== "common" ? RARITY[item.rarity][0] : c.theme.line);

/** One item as a wide row: art, words, then its action. */
function itemRow(c: Ctx, item: Item, i: number, action: (holder: Props) => UiNode): UiNode {
  const n = `Card${i + 1}`;
  return motion(surface(n, c.theme.card, 11, { LayoutOrder: i, Size: [1, 0, 0, 78] }, [
    outline(n), ...(item.rarity && item.rarity !== "common" ? [node("Frame", `${n}Mark`, { BackgroundColor3: RARITY[item.rarity][0], BorderSizePixel: 0, Size: [0, 6, 1, -16], Position: [0, 6, 0, 8] }, [corner(`${n}Mark`, 3)])] : []),
    iconTile(`${n}Icon`, item, "📦", { Size: [0, 62, 0, 62], Position: [0, 18, 0.5, -31] }),
    text(`${n}Name`, item.name, 18, c.theme.text, c.theme.bold, { Size: [1, -224, 0, 26], Position: [0, 92, 0, item.detail ? 14 : 26], TextXAlignment: "Left" }),
    ...(item.detail ? [text(`${n}Detail`, item.detail, 13, c.theme.muted, c.theme.body, { Size: [1, -224, 0, 20], Position: [0, 92, 0, 44], TextXAlignment: "Left" })] : []),
    action({ Size: [0, 112, 0, 46], Position: [1, -124, 0.5, -23] }),
    ...ribbon(n, c, item.badge),
  ]), cascade(i));
}

/** The best item as a wide banner above the rest. */
function hero(c: Ctx, item: Item, action: (holder: Props) => UiNode): UiNode {
  const [light] = RARITY[item.rarity ?? "epic"];
  return motion(surface("Hero", [shade(light, 0.55), shade(light, 0.3)], 14, { LayoutOrder: 0, Size: [1, 0, 0, 132] }, [
    outline("Hero", 4),
    iconTile("HeroIcon", { ...item, rarity: item.rarity ?? "epic" }, "🎁", { Size: [0, 108, 0, 108], Position: [0, 12, 0, 12] }),
    text("HeroName", item.name, 28, "#FFFFFF", c.theme.title, { Size: [1, -300, 0, 36], Position: [0, 136, 0, 24], TextXAlignment: "Left" }, look.ink),
    text("HeroDetail", item.detail ?? "Featured today", 15, "#FFFFFF", c.theme.body, { Size: [1, -300, 0, 40], Position: [0, 136, 0, 66], TextXAlignment: "Left" }),
    action({ Size: [0, 140, 0, 56], Position: [1, -156, 0.5, -28] }),
    ...ribbon("Hero", c, item.badge ?? "BEST"),
  ]), cascade(0), { type: "shine", delay: 1 });
}

const rank = (item: Item) => (item.rarity ? RARITIES.indexOf(item.rarity) : 0);

/** Items as rows, or one featured item over a grid, when the style asks for it. */
function arranged(c: Ctx, maxW: number, maxH: number, cell: [number, number], cards: (items: Item[], offset: number) => UiNode[], action: (item: Item, i: number) => (holder: Props) => UiNode): UiNode[] {
  const items = c.brief.items;
  if (c.layout === "list") {
    return [windowed(c, Math.min(maxW, 620), maxH, listHeight(items.length, 78), rows(items.map((item, i) => itemRow(c, item, i, action(item, i)))))];
  }
  if (c.layout === "feature" && items.length > 1) {
    const best = items.reduce((top, item, i) => (rank(item) > rank(items[top]!) ? i : top), 0);
    const rest = items.filter((_, i) => i !== best);
    const height = gridHeight(rest.length, cell[0], cell[1], maxW);
    const others = clear("Others", { LayoutOrder: 1, Size: [1, 0, 0, height + 4] }, [
      node("UIGridLayout", "OthersGrid", { CellSize: [0, cell[0], 0, cell[1]], CellPadding: [0, 14, 0, 14], HorizontalAlignment: "Center", SortOrder: "LayoutOrder" }), ...cards(rest, 1),
    ]);
    return [windowed(c, maxW, maxH, 132 + 12 + height + 4, scroller([list("Body", { Padding: [0, 12] }), hero(c, items[best]!, action(items[best]!, best)), others]))];
  }
  return [windowed(c, maxW, maxH, gridHeight(items.length, cell[0], cell[1], maxW), grid(cell[0], cell[1], cards(items, 0)))];
}

const BUILD: Record<Screen, (c: Ctx) => UiNode[]> = {
  toast: (c) => {
    const { theme, brief } = c;
    const item = brief.items[0];
    return [clear("Root", { Size: [1, 0, 1, 0] }, [
      motion(surface("Banner", theme.panel, 16, { AnchorPoint: [0.5, 0], Position: [0.5, 0, 0, 64], Size: [0.9, 0, 0, 78] }, [
        node("UISizeConstraint", "BannerLimit", { MaxSize: [420, 78] }),
        stroke("Banner", accentOf(c)[0], 2),
        iconTile("Art", item ?? { name: brief.title }, "🏆", { Size: [0, 58, 0, 58], Position: [0, 10, 0, 10] }),
        text("Title", brief.title, 19, theme.text, theme.title, { Size: [1, -92, 0, 26], Position: [0, 80, 0, 13], TextXAlignment: "Left" }),
        text("Message", brief.subtitle ?? item?.name ?? "", 14, theme.muted, theme.body, { Size: [1, -92, 0, 22], Position: [0, 80, 0, 43], TextXAlignment: "Left" }),
      ]), { type: "slide", duration: 0.45 }, { type: "autohide", delay: 3.5 }),
    ])];
  },
  shop: (c) => arranged(c, 720, 660, [196, 204], (items, offset) => items.map((item, i) => {
    const n = `Card${i + 1 + offset}`;
    return card(n, i + offset, c, edgeOf(c, item), [
      iconTile(`${n}Icon`, item, "🎁", { Size: [1, -20, 0, 80], Position: [0, 10, 0, 10] }),
      text(`${n}Name`, item.name, 18, c.theme.text, c.theme.bold, { Size: [1, -20, 0, 22], Position: [0, 10, 0, 95] }),
      text(`${n}Detail`, item.detail ?? "", 13, c.theme.muted, c.theme.body, { Size: [1, -20, 0, 30], Position: [0, 10, 0, 119] }),
      ...ribbon(n, c, item.badge),
      priced(`${n}Buy`, c, item, { Size: [1, -20, 0, 44], Position: [0, 10, 1, -50] }),
    ]);
  }), (item, i) => (holder) => priced(`${i + 1}Buy`.replace(/^/, "Row"), c, item, holder)),

  inventory: (c) => c.layout === "list" ? [windowed(c, 600, 540, listHeight(c.brief.items.length, 78), rows(c.brief.items.map((item, i) => itemRow(c, item, i, (holder) =>
    button(`Row${i + 1}Use`, item.value ?? "Use", accentOf(c), c.theme.onAccent, c.theme.bold, holder, [{ do: "custom", name: `Select_${identifier(item.name)}` }])))))] : [windowed(c, 660, 540, gridHeight(c.brief.items.length, 112, 134, 660), grid(112, 134, c.brief.items.map((item, i) => {
    const n = `Slot${i + 1}`;
    return card(n, i, c, edgeOf(c, item), [
      iconTile(`${n}Icon`, item, "📦", { Size: [1, -14, 0, 88], Position: [0, 7, 0, 7] }),
      text(`${n}Name`, item.name, 13, c.theme.text, c.theme.bold, { Size: [1, -10, 0, 30], Position: [0, 5, 1, -35] }),
      ...(item.value ? [surface(`${n}Count`, c.theme.panel, 999, { Size: [0, 44, 0, 22], Position: [1, -48, 0, 4], ZIndex: 3 }, [
        text(`${n}CountText`, item.value, 13, c.theme.text, c.theme.bold, { Size: [1, -8, 1, -4], Position: [0, 4, 0, 2], ZIndex: 4 }),
      ])] : []),
      node("TextButton", `${n}Select`, { Text: "", TextSize: 14, Font: c.theme.body, BackgroundTransparency: 1, Size: [1, 0, 1, 0], ZIndex: 5 }),
    ]);
  }).map((slot, i) => ({ ...slot, children: slot.children!.map((k) => (k.class === "TextButton" ? { ...k, onActivated: [{ do: "custom" as const, name: `Select_${identifier(c.brief.items[i]!.name)}` }] } : k)) }))))],

  rewards: (c) => c.layout === "list" ? [windowed(c, 580, 580, listHeight(c.brief.items.length, 78), rows(c.brief.items.map((item, i) => itemRow(c, { ...item, detail: item.detail ?? item.value }, i, (holder) =>
    item.progress === 1
      ? button(`Row${i + 1}Claim`, "Claimed", ["#4CCB7F", "#2E9C5B"], "#FFFFFF", c.theme.bold, holder, undefined, 15)
      : shining(true, button(`Row${i + 1}Claim`, "Claim", accentOf(c), c.theme.onAccent, c.theme.bold, holder, [{ do: "custom", name: `Claim_${i + 1}` }], 15))))))] : [windowed(c, 700, 580, gridHeight(c.brief.items.length, 146, 196, 700), grid(146, 196, c.brief.items.map((item, i) => {
    const n = `Day${i + 1}`;
    const done = item.progress === 1;
    return card(n, i, c, done ? "#4CCB7F" : edgeOf(c, item), [
      text(`${n}Name`, item.name, 15, c.theme.muted, c.theme.bold, { Size: [1, -16, 0, 20], Position: [0, 8, 0, 8] }),
      iconTile(`${n}Icon`, item, "🎁", { Size: [1, -28, 0, 82], Position: [0, 14, 0, 34] }),
      text(`${n}Value`, item.value ?? item.price ?? "", 17, c.theme.text, c.theme.bold, { Size: [1, -16, 0, 22], Position: [0, 8, 0, 122] }),
      shining(!done, button(`${n}Claim`, done ? "✓ Claimed" : "Claim", done ? ["#4CCB7F", "#2E9C5B"] : accentOf(c), done ? "#FFFFFF" : c.theme.onAccent, c.theme.bold,
        { Size: [1, -20, 0, 40], Position: [0, 10, 1, -46] }, done ? undefined : [{ do: "custom", name: `Claim_${i + 1}` }], 15)),
    ]);
  })))],

  battlepass: (c) => {
    const { theme, brief } = c;
    const fill = Math.max(0.02, brief.progress ?? 0.45);
    const tiers = brief.items.map((item, i) => {
      const n = `Tier${i + 1}`;
      const state = item.progress === 1 ? "claimed" : (item.progress ?? 0) > 0 ? "ready" : "locked";
      return card(n, i, c, state === "ready" ? accentOf(c)[0] : edgeOf(c, item), [
        text(`${n}Number`, `Tier ${i + 1}`, 14, theme.muted, theme.bold, { Size: [1, -12, 0, 18], Position: [0, 6, 0, 8] }),
        iconTile(`${n}Icon`, item, "🎁", { Size: [1, -20, 0, 82], Position: [0, 10, 0, 30] }),
        text(`${n}Name`, item.name, 14, theme.text, theme.bold, { Size: [1, -12, 0, 34], Position: [0, 6, 0, 116] }),
        shining(state === "ready", button(`${n}Claim`, state === "claimed" ? "✓" : state === "ready" ? "Claim" : "🔒", state === "claimed" ? ["#4CCB7F", "#2E9C5B"] : state === "ready" ? accentOf(c) : ["#7C8496", "#5A6172"],
          state === "ready" ? theme.onAccent : "#FFFFFF", theme.bold, { Size: [1, -18, 0, 38], Position: [0, 9, 1, -44] }, state === "ready" ? [{ do: "custom", name: `Claim_${i + 1}` }] : undefined, 15)),
        ...ribbon(n, c, item.badge),
      ]);
    });
    const track: UiNode = node("ScrollingFrame", "Track", { BackgroundTransparency: 1, BorderSizePixel: 0, Size: [1, 0, 1, -34], Position: [0, 0, 0, 34], CanvasSize: [0, 0, 0, 0], AutomaticCanvasSize: "X", ScrollingDirection: "X", ScrollBarThickness: 6 }, [
      pad("Track", 8), list("Track", { FillDirection: "Horizontal", Padding: [0, 12] }),
      ...tiers.map((t) => ({ ...t, props: { ...t.props, Size: [0, 128, 0, 200] } })),
    ]);
    return [windowed(c, 760, 460, 252, clear("Body", {}, [
      surface("Bar", theme.card, 999, { Size: [1, -8, 0, 22], Position: [0, 4, 0, 0] }, [
        stroke("Bar", theme.line),
        motion(surface("BarFill", accentOf(c), 999, { Size: [fill, -6 * fill, 1, -6], Position: [0, 3, 0, 3] }), { type: "fill", delay: 0.3 }),
        text("BarLabel", `${Math.round(fill * 100)}%`, 13, "#FFFFFF", theme.bold, { Size: [1, -12, 1, -4], Position: [0, 6, 0, 2], ZIndex: 3 }, "#000000"),
      ]),
      track,
    ]))];
  },

  quests: (c) => [windowed(c, 600, 560, listHeight(c.brief.items.length, 84), rows(c.brief.items.map((item, i) => {
    const n = `Quest${i + 1}`;
    const done = (item.progress ?? 0) >= 1;
    const fill = Math.max(0.02, item.progress ?? 0);
    return motion(surface(n, c.theme.card, 14, { LayoutOrder: i, Size: [1, 0, 0, 84] }, [
      stroke(n, done ? "#4CCB7F" : c.theme.line, done ? 2 : 1.5),
      iconTile(`${n}Icon`, item, "🎯", { Size: [0, 60, 0, 60], Position: [0, 12, 0.5, -30] }),
      text(`${n}Name`, item.name, 17, c.theme.text, c.theme.bold, { Size: [1, -212, 0, 22], Position: [0, 84, 0, 12], TextXAlignment: "Left" }),
      text(`${n}Detail`, item.detail ?? "", 12, c.theme.muted, c.theme.body, { Size: [1, -212, 0, 16], Position: [0, 84, 0, 36], TextXAlignment: "Left" }),
      surface(`${n}Bar`, c.theme.panel, 999, { Size: [1, -212, 0, 12], Position: [0, 84, 1, -20] }, [motion(surface(`${n}Fill`, done ? ["#4CCB7F", "#2E9C5B"] : accentOf(c), 999, { Size: [fill, 0, 1, 0] }), { type: "fill", delay: cascade(i).delay + 0.2 })]),
      done
        ? shining(true, button(`${n}Claim`, item.value ? `Claim ${item.value}` : "Claim", ["#4CCB7F", "#2E9C5B"], "#FFFFFF", c.theme.bold, { Size: [0, 110, 0, 44], Position: [1, -122, 0.5, -22] }, [{ do: "custom", name: `Claim_${identifier(item.name)}` }], 15))
        : text(`${n}Reward`, item.value ?? "", 16, c.theme.text, c.theme.bold, { Size: [0, 108, 0, 24], Position: [1, -120, 0.5, -12] }),
      ...ribbon(n, c, item.badge),
    ]), cascade(i));
  })))],

  levels: (c) => [windowed(c, 640, 540, gridHeight(c.brief.items.length, 104, 112, 640), grid(104, 112, c.brief.items.map((item, i) => {
    const n = `Level${i + 1}`;
    const locked = item.progress === 0;
    const stars = Math.min(3, Math.max(0, Number(item.value) || 0));
    const face = card(n, i, c, locked ? c.theme.line : accentOf(c)[0], [
      text(`${n}Number`, locked ? "🔒" : String(i + 1), 40, locked ? c.theme.muted : c.theme.text, c.theme.title, { Size: [1, -16, 0, 52], Position: [0, 8, 0, 14] }),
      text(`${n}Stars`, locked ? "" : "⭐".repeat(stars), 17, c.theme.text, c.theme.bold, { Size: [1, -12, 0, 24], Position: [0, 6, 1, -34] }),
      node("TextButton", `${n}Play`, { Text: "", TextSize: 14, Font: c.theme.body, BackgroundTransparency: 1, Size: [1, 0, 1, 0], ZIndex: 5 }),
    ]);
    return { ...face, children: face.children!.map((k) => (k.class === "TextButton" && !locked ? { ...k, onActivated: [{ do: "custom" as const, name: `Level_${i + 1}` }] } : k)) };
  })))],

  reveal: (c) => {
    const { theme, brief } = c;
    const item = brief.items[0]!;
    const rarity = item.rarity ?? "rare";
    const act = brief.buttons[0]?.label ?? "Collect";
    return [motion(node("Frame", "Root", { Size: [1, 0, 1, 0], BackgroundColor3: theme.dim, BackgroundTransparency: 0.15, BorderSizePixel: 0 }, [
      clear("Stage", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.8, 0, 0, 370] }, [
        node("UISizeConstraint", "StageLimit", { MaxSize: [420, 370] }),
        text("Title", brief.title, 30, theme.text, theme.title, { Size: [1, 0, 0, 36] }, theme.dim),
        motion(clear("Rays", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0, 145], Size: [0, 2, 0, 2] }, Array.from({ length: 8 }, (_, i) =>
          node("Frame", `Ray${i + 1}`, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0, 22, 0, 330], Rotation: i * 22.5, BackgroundColor3: RARITY[rarity][0], BackgroundTransparency: 0.86, BorderSizePixel: 0 }, [corner(`Ray${i + 1}`, 999)]))), { type: "spin", duration: 18 }),
        motion(node("Frame", "Glow", { AnchorPoint: [0.5, 0], Position: [0.5, 0, 0, 40], Size: [0, 210, 0, 210], BackgroundColor3: RARITY[rarity][0], BackgroundTransparency: 0.78, BorderSizePixel: 0 }, [corner("Glow", 999)]), { type: "pulse", delay: 0.6 }),
        motion(iconTile("Prize", { ...item, rarity }, "🎁", { AnchorPoint: [0.5, 0], Position: [0.5, 0, 0, 65], Size: [0, 160, 0, 160], ZIndex: 2 }), { type: "pop", delay: 0.2, duration: 0.5 }),
        text("Rarity", rarity.toUpperCase(), 16, RARITY[rarity][0], theme.bold, { Size: [1, 0, 0, 20], Position: [0, 0, 0, 250] }),
        text("Name", item.name, 26, theme.text, theme.title, { Size: [1, 0, 0, 30], Position: [0, 0, 0, 272] }),
        motion(shining(true, button("Collect", act, accentOf(c), theme.onAccent, theme.bold, { AnchorPoint: [0.5, 0], Size: [0, 220, 0, 54], Position: [0.5, 0, 0, 312] }, [{ do: "custom", name: identifier(act) }, { do: "hide", target: "Root" }], 22)), { type: "pop", delay: 0.5 }),
      ]),
    ]), { type: "fade" })];
  },

  settings: (c) => [windowed(c, 560, 520, listHeight(c.brief.items.length, 66), rows(c.brief.items.map((item, i) => {
    const n = `Row${i + 1}`;
    const state = (item.value ?? "on").toLowerCase();
    const toggle = state === "on" || state === "off";
    const control = toggle
      ? button(`${n}Toggle`, state === "on" ? "On" : "Off", state === "on" ? accentOf(c) : ["#7C8496", "#5A6172"], state === "on" ? c.theme.onAccent : "#FFFFFF", c.theme.bold,
          { Size: [0, 84, 0, 40], Position: [1, -98, 0.5, -20] }, [{ do: "custom", name: `Toggle_${identifier(item.name)}` }], 15)
      : surface(`${n}Value`, c.theme.panel, 10, { Size: [0, 110, 0, 36], Position: [1, -124, 0.5, -18] }, [
          stroke(`${n}Value`, c.theme.line),
          text(`${n}ValueText`, item.value!, 15, c.theme.text, c.theme.bold, { Size: [1, -12, 1, -8], Position: [0, 6, 0, 4] }),
        ]);
    return motion(surface(n, c.theme.card, 12, { LayoutOrder: i, Size: [1, 0, 0, 66] }, [
      stroke(n, c.theme.line),
      text(`${n}Name`, item.name, 17, c.theme.text, c.theme.bold, { Size: [1, -140, 0, 24], Position: [0, 16, 0, item.detail ? 11 : 21], TextXAlignment: "Left" }),
      ...(item.detail ? [text(`${n}Detail`, item.detail, 12, c.theme.muted, c.theme.body, { Size: [1, -140, 0, 18], Position: [0, 16, 0, 37], TextXAlignment: "Left" })] : []),
      control,
    ]), cascade(i));
  })))],

  leaderboard: (c) => [windowed(c, 520, 540, listHeight(c.brief.items.length, 56), rows(c.brief.items.map((item, i) => {
    const n = `Rank${i + 1}`;
    const medal = [RARITY.legendary, ["#D7DEEA", "#97A3B8"], ["#D89A68", "#A5663A"]][i] as [string, string] | undefined;
    return motion(surface(n, c.theme.card, 12, { LayoutOrder: i, Size: [1, 0, 0, 56] }, [
      stroke(n, medal ? medal[0] : c.theme.line, medal ? 2 : 1.5),
      surface(`${n}Badge`, medal ?? c.theme.panel, 999, { Size: [0, 38, 0, 38], Position: [0, 10, 0.5, -19] }, [
        text(`${n}Place`, String(i + 1), 17, medal ? "#231803" : c.theme.text, c.theme.bold, { Size: [1, -8, 1, -8], Position: [0, 4, 0, 4] }),
      ]),
      text(`${n}Name`, item.name, 17, c.theme.text, c.theme.bold, { Size: [1, -190, 0, 24], Position: [0, 60, 0.5, -12], TextXAlignment: "Left" }),
      text(`${n}Score`, item.value ?? item.price ?? "", 17, c.theme.muted, c.theme.bold, { Size: [0, 110, 0, 24], Position: [1, -124, 0.5, -12], TextXAlignment: "Right" }),
    ]), cascade(i));
  })))],

  dialog: (c) => {
    const { brief, theme } = c;
    const each = 1 / brief.buttons.length;
    return [motion(node("Frame", "Root", { Size: [1, 0, 1, 0], BackgroundColor3: theme.dim, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, [
      motion(surface("Panel", theme.panel, 20, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.88, 0, 0, 290] }, [
        node("UISizeConstraint", "PanelLimit", { MaxSize: [440, 290] }),
        stroke("Panel", accentOf(c)[0], 2),
        ...(brief.items[0] ? [iconTile("Art", brief.items[0], "⭐", { Size: [0, 78, 0, 78], Position: [0.5, -39, 0, 20] })] : []),
        text("Title", brief.title, 28, theme.text, theme.title, { Size: [1, -40, 0, 36], Position: [0, 20, 0, brief.items[0] ? 108 : 40] }),
        text("Message", brief.subtitle ?? "", 16, theme.muted, theme.body, { Size: [1, -48, 0, brief.items[0] ? 56 : 96], Position: [0, 24, 0, brief.items[0] ? 150 : 90] }),
        ...brief.buttons.map((b, i) => {
          const s = styleColors(c, b.style ?? (i === brief.buttons.length - 1 ? "primary" : "secondary"));
          return button(`Choice${i + 1}`, b.label, s.colors, s.ink, theme.bold, { Size: [each, -12 - 12 / brief.buttons.length, 0, 52], Position: [each * i, 12 - (12 / brief.buttons.length) * i, 1, -66] },
            [{ do: "custom", name: identifier(b.label) }, { do: "hide", target: "Root" }]);
        }),
      ]), { type: "pop" }),
    ]), { type: "fade" })];
  },

  menu: (c) => {
    const { brief, theme } = c;
    return [surface("Root", [shade(theme.panel[0], 1.05), theme.dim], 0, { Size: [1, 0, 1, 0] }, [
      clear("Column", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.86, 0, 0.92, 0] }, [
        node("UISizeConstraint", "ColumnLimit", { MaxSize: [420, 640] }),
        list("Column", { Padding: [0, 12], HorizontalAlignment: "Center", VerticalAlignment: "Center" }),
        motion(text("Title", brief.title, 56, theme.text, theme.title, { Size: [1, 0, 0.12, 0], LayoutOrder: 0 }, theme.dim), { type: "pop", duration: 0.5 }),
        ...(brief.subtitle ? [text("Subtitle", brief.subtitle, 18, theme.muted, theme.body, { Size: [1, 0, 0.05, 0], LayoutOrder: 1 })] : []),
        ...brief.buttons.map((b, i) => {
          const s = styleColors(c, b.style ?? (i === 0 ? "primary" : "secondary"));
          const made = button(`Menu${i + 1}`, b.label, s.colors, s.ink, theme.bold, { Size: [1, 0, 0.12, 0], LayoutOrder: i + 2 }, [{ do: "custom", name: identifier(b.label) }], 22);
          return motion(shining(i === 0, made), cascade(i * 2 + 2));
        }),
      ]),
    ])];
  },

  hud: (c) => {
    const { brief, theme } = c;
    const bars = brief.items.slice(0, 4).map((item, i) => {
      const n = `Stat${i + 1}`;
      const fill = Math.max(0.02, item.progress ?? 1);
      const colors: [string, string] = [["#FF6B6B", "#D63A3A"], ["#5BC8FF", "#2A86D1"], ["#7BE07B", "#3BA84C"], accentOf(c)][i] as [string, string];
      return surface(n, theme.card, 10, { LayoutOrder: i, Size: [1, 0, 0, 34] }, [
        stroke(n, theme.line),
        motion(surface(`${n}Fill`, colors, 8, { Size: [fill, -6 * fill, 1, -6], Position: [0, 3, 0, 3] }), { type: "fill", delay: 0.2 + i * 0.1 }),
        text(`${n}Label`, `${item.icon ?? ""} ${item.name}${item.value ? `  ${item.value}` : ""}`.trim(), 15, "#FFFFFF", theme.bold, { Size: [1, -20, 1, -10], Position: [0, 10, 0, 5], ZIndex: 3, TextXAlignment: "Left" }, "#000000"),
      ]);
    });
    return [clear("Root", { Size: [1, 0, 1, 0] }, [
      ...(brief.currency ? [pill("Currency", brief.currency, c, { Size: [0, 170, 0, 44], Position: [1, -186, 0, 56] })] : []),
      ...(bars.length ? [clear("Stats", { AnchorPoint: [0, 1], Position: [0, 16, 1, -16], Size: [0.4, 0, 0, bars.length * 42] }, [
        node("UISizeConstraint", "StatsLimit", { MinSize: [180, 34], MaxSize: [320, 200] }), list("Stats", { Padding: [0, 8], VerticalAlignment: "Bottom" }), ...bars,
      ])] : []),
      clear("Actions", { AnchorPoint: [1, 0.5], Position: [1, -16, 0.5, 0], Size: [0, 150, 0, brief.buttons.length * 62] }, [
        list("Actions", { Padding: [0, 8], HorizontalAlignment: "Right" }),
        ...brief.buttons.map((b, i) => {
          const s = styleColors(c, b.style);
          return button(`Action${i + 1}`, b.label, s.colors, s.ink, theme.bold, { Size: [1, 0, 0, 54], LayoutOrder: i }, [{ do: "custom", name: identifier(b.label) }]);
        }),
      ]),
    ])];
  },
};

const seedOf = (text: string) => [...text].reduce((h, ch) => (Math.imul(h, 31) + ch.codePointAt(0)!) >>> 0, 7);

/** The choices a brief ends up with; unspecified ones vary with the title (or `seed`). */
export function resolveStyle(input: unknown) {
  const brief = Brief.parse(input);
  const seed = brief.seed !== undefined ? Math.abs(brief.seed) : seedOf(`${brief.screen}:${brief.title}`);
  const pick = <T,>(options: readonly T[], shift: number) => options[Math.floor(seed / shift) % options.length]!;
  const s = brief.style ?? {};
  return {
    theme: brief.theme ?? pick(THEME_NAMES, 1),
    look: s.look ?? ("chunky" as const),
    header: s.header ?? pick(["ribbon", "ribbon", "bar"] as const, 7),
    corners: s.corners ?? pick(["round", "round", "sharp", "pill"] as const, 17),
    layout: s.layout ?? ("grid" as const),
    motion: s.motion ?? ("lively" as const),
  };
}

/** Keep every animation, only the window's own, or none. */
function settle(n: UiNode, level: "lively" | "calm" | "none"): UiNode {
  const animate = level === "none" ? [] : (n.animate ?? []).filter((a) => level === "lively" || a.type === "fade" || a.type === "autohide" || a.type === "slide" || ((n.name === "Panel" || n.name === "Shadow") && a.type === "pop"));
  const { animate: _was, ...rest } = n;
  return { ...rest, ...(animate.length ? { animate } : {}), ...(n.children ? { children: n.children.map((k) => settle(k, level)) } : {}) };
}

function override(n: UiNode, changes: Map<string, { props?: Record<string, unknown>; remove?: boolean }>): UiNode | null {
  const change = changes.get(n.name);
  if (change?.remove) return null;
  const children = n.children?.map((k) => override(k, changes)).filter((k): k is UiNode => !!k);
  return { ...n, ...(change?.props ? { props: { ...n.props, ...change.props } } : {}), ...(children ? { children } : {}) };
}

/** Turn a brief into a styled, validated UI spec. Throws if the brief or an override is unusable. */
export function designScreen(input: unknown): UiSpec {
  const parsed = Brief.safeParse(input);
  if (!parsed.success) throw new Error("Invalid screen brief:\n" + parsed.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"));
  const brief = parsed.data;
  const chosen = resolveStyle(brief);
  const colors = brief.style?.colors ?? {};
  const base = THEMES[chosen.theme];
  const two = (hex: string): [string, string] => [shade(hex, 1.1), shade(hex, 0.8)];
  const theme: Theme = {
    ...base,
    ...(colors.panel ? { panel: two(colors.panel) } : {}), ...(colors.card ? { card: two(colors.card) } : {}),
    ...(colors.text ? { text: colors.text } : {}), ...(colors.muted ? { muted: colors.muted } : {}), ...(colors.backdrop ? { dim: colors.backdrop } : {}),
    title: brief.style?.titleFont ?? base.title, body: brief.style?.bodyFont ?? base.body, bold: brief.style?.bodyFont ?? base.bold,
  };
  look = { ink: colors.outline ?? (chosen.look === "clean" ? base.line : "#14101F"), chunky: chosen.look === "chunky", radius: chosen.corners === "sharp" ? 0.3 : chosen.corners === "pill" ? 1.8 : 1 };
  const ctx: Ctx = { brief, theme, header: chosen.header, layout: chosen.layout };
  const name = `${brief.screen[0]!.toUpperCase()}${brief.screen.slice(1)}Gui`;
  let root: UiNode = node("ScreenGui", name, { ResetOnSpawn: false, IgnoreGuiInset: true, ZIndexBehavior: "Sibling" }, BUILD[brief.screen](ctx));
  if (chosen.motion !== "lively") root = settle(root, chosen.motion);
  if (brief.overrides?.length) {
    root = override(root, new Map(brief.overrides.map((o) => [o.name, o])))!;
    validateSpec({ schemaVersion: 1, root }); // the caller's edits must be as valid as ours
  }
  return { schemaVersion: 1, root };
}

const items = (list: Array<[string, string, string, (typeof RARITIES)[number]?, string?]>) => list.map(([icon, name, x, rarity, detail]) => ({ icon, name, price: x, value: x, rarity, detail }));

/** Starter content for each screen: usable with no model at all, and shown to models as the format. */
export const SAMPLES: Record<Screen, z.input<typeof Brief>> = {
  toast: { screen: "toast", title: "Achievement unlocked!", subtitle: "Slime Slayer · +250 coins", theme: "gold", items: [{ name: "Trophy", icon: "🏆", rarity: "epic" }] },
  shop: { screen: "shop", title: "Item Shop", subtitle: "New stock every day", theme: "midnight", currency: "1,250", items: items([["⚔️", "Iron Sword", "150", "common", "A dependable blade"], ["🛡️", "Knight Shield", "300", "rare", "Blocks more damage"], ["🧪", "Speed Potion", "90", "common", "Run faster for 30s"], ["🔥", "Flame Staff", "950", "epic", "Sets foes alight"], ["👑", "Royal Crown", "2,400", "legendary", "Shine above all"], ["🏹", "Hunter Bow", "420", "rare", "Long range shots"]]).map((item, i) => (i === 3 ? { ...item, badge: "NEW" } : i === 2 ? { ...item, badge: "-30%" } : item)) },
  inventory: { screen: "inventory", title: "Backpack", theme: "gold", items: items([["⚔️", "Sword", "x1", "rare"], ["🧪", "Potion", "x12"], ["🌲", "Wood", "x84"], ["💎", "Gem", "x7", "epic"], ["🐉", "Dragon Egg", "x1", "legendary"], ["🍎", "Apple", "x23"], ["🗝️", "Old Key", "x2", "rare"], ["🧱", "Stone", "x61"]]) },
  rewards: { screen: "rewards", title: "Daily Rewards", subtitle: "Come back tomorrow for more", theme: "candy", items: [["Day 1", "100", "💰"], ["Day 2", "200", "💰"], ["Day 3", "Potion", "🧪"], ["Day 4", "500", "💰"], ["Day 5", "Gem", "💎"], ["Day 6", "900", "💰"], ["Day 7", "Pet", "🐾"]].map(([name, value, icon], i) => ({ name: name!, value, icon, progress: i < 2 ? 1 : 0, rarity: i === 6 ? "legendary" : i === 4 ? "epic" : "common" })) },
  settings: { screen: "settings", title: "Settings", theme: "light", items: [{ name: "Music", detail: "Background soundtrack", value: "on" }, { name: "Sound effects", value: "on" }, { name: "Screen shake", detail: "Camera kick on hits", value: "off" }, { name: "Graphics", value: "High" }] },
  leaderboard: { screen: "leaderboard", title: "Top Players", theme: "neon", items: [["NovaBlade", "48,210"], ["PixelFox", "41,875"], ["IronLark", "39,002"], ["MossyOak", "31,440"], ["Quasar", "28,915"], ["Tangerine", "22,130"]].map(([name, value]) => ({ name: name!, value })) },
  battlepass: { screen: "battlepass", title: "Season 3 Pass", subtitle: "Level 7 · 450 / 1,000 XP", theme: "neon", progress: 0.45, items: [["Coins", "🪙", "common", 1], ["Potion", "🧪", "common", 1], ["Trail", "✨", "rare", 1], ["Crate", "📦", "rare", 0.5], ["Gems", "💎", "epic", 0], ["Wings", "🦋", "epic", 0], ["Dragon", "🐉", "legendary", 0]].map(([name, icon, rarity, progress]) => ({ name: name as string, icon: icon as string, rarity: rarity as "rare", progress: progress as number })) },
  quests: { screen: "quests", title: "Daily Quests", subtitle: "Resets in 5 hours", theme: "forest", items: [{ name: "Slime Hunter", detail: "Defeat 10 slimes", icon: "👾", progress: 1, value: "100" }, { name: "Treasure Seeker", detail: "Open 3 chests", icon: "🧰", progress: 0.66, value: "250" }, { name: "Explorer", detail: "Visit the ice caves", icon: "🗺️", progress: 0, value: "400", badge: "NEW" }] },
  levels: { screen: "levels", title: "Choose a Level", theme: "candy", items: Array.from({ length: 10 }, (_, i) => ({ name: `Level ${i + 1}`, value: String([3, 3, 2, 3, 1, 0, 0, 0, 0, 0][i]), progress: i < 6 ? 1 : 0 })) },
  reveal: { screen: "reveal", title: "You found it!", theme: "midnight", items: [{ name: "Frost Phoenix", icon: "🐦", rarity: "legendary" }], buttons: [{ label: "Collect" }] },
  dialog: { screen: "dialog", title: "Level Up!", subtitle: "You reached level 12 and unlocked the Forest Temple.", theme: "gold", items: [{ name: "Star", icon: "🏆", rarity: "legendary" }], buttons: [{ label: "Later" }, { label: "Explore" }] },
  menu: { screen: "menu", title: "SKY RAIDERS", subtitle: "Season 2", theme: "midnight", buttons: [{ label: "Play" }, { label: "Shop" }, { label: "Settings" }] },
  hud: { screen: "hud", title: "HUD", theme: "forest", currency: "3,480", items: [{ name: "Health", icon: "❤️", value: "80/100", progress: 0.8 }, { name: "Stamina", icon: "⚡", value: "45/100", progress: 0.45 }], buttons: [{ label: "🎒 Bag", style: "secondary" }, { label: "🗺️ Map", style: "secondary" }, { label: "🛒 Shop" }] },
};
