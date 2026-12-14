/**
 * Designed screens: the caller (a person, a model or an agent) supplies content; this file owns the
 * layout and the styling, so the result is consistent whichever model wrote the words.
 *
 * Roblox gotcha this relies on: UIGradient multiplies the object it sits on, text included. So gradient
 * surfaces are white, carry no text of their own, and put their labels in child TextLabels.
 */
import { z } from "zod";
import type { UiNode, UiSpec } from "./schema.js";

export const SCREENS = ["shop", "inventory", "rewards", "settings", "leaderboard", "dialog", "menu", "hud"] as const;
export type Screen = (typeof SCREENS)[number];
export const THEME_NAMES = ["midnight", "gold", "neon", "candy", "forest", "light"] as const;
type ThemeName = (typeof THEME_NAMES)[number];
const RARITIES = ["common", "rare", "epic", "legendary"] as const;

// Roblox draws newer emoji (the U+1FA70 block, seen in Studio with the coin) as empty boxes.
const drawable = (s: string) => s.replace(/\u{1FA99}/gu, "💰").replace(/[\u{1FA70}-\u{1FAFF}]/gu, "✨");
const words = (max: number) => z.coerce.string().transform((s) => drawable(s).slice(0, max));
const Item = z.object({
  name: words(40),
  detail: words(90).optional(),
  price: words(12).optional(),
  value: words(16).optional(),
  icon: words(200).optional(),
  rarity: z.enum(RARITIES).optional().catch(undefined),
  progress: z.number().min(0).max(1).optional().catch(undefined),
});
const Button = z.object({ label: words(24), style: z.enum(["primary", "secondary", "danger"]).optional().catch(undefined) });

export const Brief = z.object({
  screen: z.enum(SCREENS),
  title: words(40),
  subtitle: words(120).optional(),
  theme: z.enum(THEME_NAMES).catch("midnight"),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().catch(undefined),
  currency: words(16).optional(),
  items: z.array(Item).max(24).default([]),
  buttons: z.array(Button).max(5).default([]),
}).superRefine((b, ctx) => {
  const need = (path: "items" | "buttons") => ctx.addIssue({ code: "custom", path: [path], message: `a ${b.screen} screen needs at least one entry` });
  if (["shop", "inventory", "rewards", "settings", "leaderboard"].includes(b.screen) && !b.items.length) need("items");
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
const corner = (name: string, px: number) => node("UICorner", `${name}Corner`, { CornerRadius: [0, px] });
const stroke = (name: string, color: string, thickness = 1.5, extra: Props = {}) => node("UIStroke", `${name}Stroke`, { Color: color, Thickness: thickness, ApplyStrokeMode: "Border", ...extra });
const gradient = (name: string, [top, bottom]: [string, string]) => node("UIGradient", `${name}Gradient`, { Rotation: 90, Color: [{ t: 0, color: top }, { t: 1, color: bottom }] });
const pad = (name: string, x: number, y = x) => node("UIPadding", `${name}Padding`, { PaddingLeft: [0, x], PaddingRight: [0, x], PaddingTop: [0, y], PaddingBottom: [0, y] });
const list = (name: string, props: Props) => node("UIListLayout", `${name}List`, { SortOrder: "LayoutOrder", ...props });
const clear = (name: string, props: Props, children: UiNode[] = []) => node("Frame", name, { BackgroundTransparency: 1, BorderSizePixel: 0, ...props }, children);

/** A gradient surface with rounded corners. */
function surface(name: string, colors: [string, string], radius: number, props: Props, children: UiNode[] = []): UiNode {
  return node("Frame", name, { BackgroundColor3: "#FFFFFF", BorderSizePixel: 0, ...props }, [corner(name, radius), gradient(name, colors), ...children]);
}

/** Text that shrinks to fit, never above `size`. `outline` adds a stroke around the glyphs. */
function text(name: string, value: string, size: number, color: string, font: string, props: Props = {}, outline?: string): UiNode {
  return node("TextLabel", name, { Text: value, TextSize: size, TextColor3: color, Font: font, BackgroundTransparency: 1, BorderSizePixel: 0, TextScaled: true, TextWrapped: true, ...props }, [
    node("UITextSizeConstraint", `${name}Limit`, { MinTextSize: Math.min(size, 11), MaxTextSize: size }),
    ...(outline ? [node("UIStroke", `${name}Outline`, { Color: outline, Thickness: 2, ApplyStrokeMode: "Contextual", Transparency: 0.35 })] : []),
  ]);
}

const identifier = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 30) || "Item";

/** A raised button: a darker edge underneath and a face that sinks when pressed. */
function button(name: string, label: string, colors: [string, string], ink: string, font: string, holder: Props, action: UiNode["onActivated"], size = 18): UiNode {
  const face: UiNode = {
    class: "TextButton", name,
    props: { Text: "", TextSize: 14, Font: font, AutoButtonColor: false, BackgroundColor3: "#EBEBEB", BorderSizePixel: 0, Size: [1, 0, 1, -4], Position: [0, 0, 0, 0] },
    interactions: { hover: { BackgroundColor3: "#FFFFFF" }, press: { Position: [0, 0, 0, 3] }, tweenSeconds: 0.08 },
    onActivated: action,
    children: [corner(name, 10), gradient(name, colors), text(`${name}Label`, label, size, ink, font, { Size: [1, -12, 1, -6], Position: [0, 6, 0, 3] })],
  };
  return clear(`${name}Holder`, holder, [
    node("Frame", `${name}Edge`, { BackgroundColor3: shade(colors[1], 0.6), BorderSizePixel: 0, Size: [1, 0, 1, -4], Position: [0, 0, 0, 4] }, [corner(`${name}Edge`, 10)]),
    face,
  ]);
}

/** Emoji (or an uploaded image id) on a coloured tile. */
function iconTile(name: string, item: Item, fallback: string, props: Props): UiNode {
  const colors = RARITY[item.rarity ?? "common"];
  const icon = item.icon ?? "";
  const art = /^rbxassetid:\/\/\d+$/.test(icon)
    ? node("ImageLabel", `${name}Art`, { Image: icon, ScaleType: "Fit", BackgroundTransparency: 1, Size: [0.8, 0, 0.8, 0], Position: [0.1, 0, 0.1, 0], ZIndex: 2 })
    : text(`${name}Art`, [...(icon || fallback)].slice(0, 2).join(""), 56, "#FFFFFF", "GothamBold", { Size: [0.8, 0, 0.8, 0], Position: [0.1, 0, 0.1, 0], ZIndex: 2 });
  const disc = item.rarity === "legendary" ? [node("Frame", `${name}Disc`, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.86, 0, 0.86, 0], BackgroundColor3: "#000000", BackgroundTransparency: 0.7, BorderSizePixel: 0 }, [
    corner(`${name}Disc`, 999), node("UIAspectRatioConstraint", `${name}DiscShape`, { AspectRatio: 1 }),
  ])] : [];
  return surface(name, colors, 12, props, [stroke(name, shade(colors[0], 1.4), 1.5, { Transparency: 0.4 }), ...disc, art]);
}

interface Ctx { brief: Brief; theme: Theme }
const accentOf = ({ brief, theme }: Ctx): [string, string] => (brief.accent ? [shade(brief.accent, 1.15), shade(brief.accent, 0.82)] : theme.accent);
const styleColors = (c: Ctx, style: string | undefined): { colors: [string, string]; ink: string } =>
  style === "danger" ? { colors: ["#FF6B6B", "#D63A3A"], ink: "#FFFFFF" }
  : style === "secondary" ? { colors: [shade(c.theme.card[0], 1.12), c.theme.card[1]], ink: c.theme.text }
  : { colors: accentOf(c), ink: c.theme.onAccent };

function pill(name: string, value: string, c: Ctx, props: Props): UiNode {
  return surface(name, c.theme.card, 999, props, [stroke(name, c.theme.line), text(`${name}Text`, `💰 ${value}`, 17, c.theme.text, c.theme.bold, { Size: [1, -20, 1, -12], Position: [0, 10, 0, 6] })]);
}

/** A centred window: title bar, optional currency, close button and a body. */
function windowed(c: Ctx, maxW: number, limitH: number, contentH: number, body: UiNode): UiNode {
  const { theme, brief } = c;
  const headerH = brief.subtitle ? 84 : 64;
  const maxH = Math.max(240, Math.min(limitH, headerH + 32 + contentH));
  const reserved = brief.currency ? 210 : 60;
  const header = clear("Header", { Size: [1, -40, 0, headerH], Position: [0, 20, 0, 8] }, [
    text("Title", brief.title, 30, theme.text, theme.title, { Size: [1, -reserved, 0, 40], Position: [0, 0, 0, 8], TextXAlignment: "Left" }),
    ...(brief.subtitle ? [text("Subtitle", brief.subtitle, 15, theme.muted, theme.body, { Size: [1, -reserved, 0, 22], Position: [0, 0, 0, 50], TextXAlignment: "Left" })] : []),
    ...(brief.currency ? [pill("Currency", brief.currency, c, { Size: [0, 130, 0, 38], Position: [1, -186, 0, 9] })] : []),
    button("Close", "X", ["#FF6B6B", "#D63A3A"], "#FFFFFF", theme.bold, { Size: [0, 42, 0, 44], Position: [1, -42, 0, 6] }, [{ do: "hide", target: "Root" }], 20),
  ]);
  const placed: UiNode = { ...body, props: { ...body.props, Position: [0, 16, 0, headerH + 16], Size: [1, -32, 1, -(headerH + 32)] } };
  return node("Frame", "Root", { Size: [1, 0, 1, 0], BackgroundColor3: theme.dim, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, [
    surface("Panel", theme.panel, 20, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.92, 0, 0.86, 0] }, [
      node("UISizeConstraint", "PanelLimit", { MinSize: [300, 240], MaxSize: [maxW, maxH] }),
      stroke("Panel", theme.line, 2), header, placed,
    ]),
  ]);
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
  return surface(name, c.theme.card, 14, { LayoutOrder: order }, [stroke(name, edge, 1.5), ...children]);
}
const edgeOf = (c: Ctx, item: Item) => (item.rarity && item.rarity !== "common" ? RARITY[item.rarity][0] : c.theme.line);

const BUILD: Record<Screen, (c: Ctx) => UiNode[]> = {
  shop: (c) => [windowed(c, 720, 660, gridHeight(c.brief.items.length, 196, 204, 720), grid(196, 204, c.brief.items.map((item, i) => {
    const n = `Card${i + 1}`;
    return card(n, i, c, edgeOf(c, item), [
      iconTile(`${n}Icon`, item, "🎁", { Size: [1, -20, 0, 80], Position: [0, 10, 0, 10] }),
      text(`${n}Name`, item.name, 18, c.theme.text, c.theme.bold, { Size: [1, -20, 0, 22], Position: [0, 10, 0, 95] }),
      text(`${n}Detail`, item.detail ?? "", 13, c.theme.muted, c.theme.body, { Size: [1, -20, 0, 30], Position: [0, 10, 0, 119] }),
      button(`${n}Buy`, item.price ? `💰 ${item.price}` : "Get", accentOf(c), c.theme.onAccent, c.theme.bold, { Size: [1, -20, 0, 44], Position: [0, 10, 1, -50] }, [{ do: "custom", name: `Buy_${identifier(item.name)}` }]),
    ]);
  })))],

  inventory: (c) => [windowed(c, 660, 540, gridHeight(c.brief.items.length, 112, 134, 660), grid(112, 134, c.brief.items.map((item, i) => {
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

  rewards: (c) => [windowed(c, 700, 580, gridHeight(c.brief.items.length, 146, 196, 700), grid(146, 196, c.brief.items.map((item, i) => {
    const n = `Day${i + 1}`;
    const done = item.progress === 1;
    return card(n, i, c, done ? "#4CCB7F" : edgeOf(c, item), [
      text(`${n}Name`, item.name, 15, c.theme.muted, c.theme.bold, { Size: [1, -16, 0, 20], Position: [0, 8, 0, 8] }),
      iconTile(`${n}Icon`, item, "🎁", { Size: [1, -28, 0, 82], Position: [0, 14, 0, 34] }),
      text(`${n}Value`, item.value ?? item.price ?? "", 17, c.theme.text, c.theme.bold, { Size: [1, -16, 0, 22], Position: [0, 8, 0, 122] }),
      button(`${n}Claim`, done ? "✓ Claimed" : "Claim", done ? ["#4CCB7F", "#2E9C5B"] : accentOf(c), done ? "#FFFFFF" : c.theme.onAccent, c.theme.bold,
        { Size: [1, -20, 0, 40], Position: [0, 10, 1, -46] }, done ? undefined : [{ do: "custom", name: `Claim_${i + 1}` }], 15),
    ]);
  })))],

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
    return surface(n, c.theme.card, 12, { LayoutOrder: i, Size: [1, 0, 0, 66] }, [
      stroke(n, c.theme.line),
      text(`${n}Name`, item.name, 17, c.theme.text, c.theme.bold, { Size: [1, -140, 0, 24], Position: [0, 16, 0, item.detail ? 11 : 21], TextXAlignment: "Left" }),
      ...(item.detail ? [text(`${n}Detail`, item.detail, 12, c.theme.muted, c.theme.body, { Size: [1, -140, 0, 18], Position: [0, 16, 0, 37], TextXAlignment: "Left" })] : []),
      control,
    ]);
  })))],

  leaderboard: (c) => [windowed(c, 520, 540, listHeight(c.brief.items.length, 56), rows(c.brief.items.map((item, i) => {
    const n = `Rank${i + 1}`;
    const medal = [RARITY.legendary, ["#D7DEEA", "#97A3B8"], ["#D89A68", "#A5663A"]][i] as [string, string] | undefined;
    return surface(n, c.theme.card, 12, { LayoutOrder: i, Size: [1, 0, 0, 56] }, [
      stroke(n, medal ? medal[0] : c.theme.line, medal ? 2 : 1.5),
      surface(`${n}Badge`, medal ?? c.theme.panel, 999, { Size: [0, 38, 0, 38], Position: [0, 10, 0.5, -19] }, [
        text(`${n}Place`, String(i + 1), 17, medal ? "#231803" : c.theme.text, c.theme.bold, { Size: [1, -8, 1, -8], Position: [0, 4, 0, 4] }),
      ]),
      text(`${n}Name`, item.name, 17, c.theme.text, c.theme.bold, { Size: [1, -190, 0, 24], Position: [0, 60, 0.5, -12], TextXAlignment: "Left" }),
      text(`${n}Score`, item.value ?? item.price ?? "", 17, c.theme.muted, c.theme.bold, { Size: [0, 110, 0, 24], Position: [1, -124, 0.5, -12], TextXAlignment: "Right" }),
    ]);
  })))],

  dialog: (c) => {
    const { brief, theme } = c;
    const each = 1 / brief.buttons.length;
    return [node("Frame", "Root", { Size: [1, 0, 1, 0], BackgroundColor3: theme.dim, BackgroundTransparency: 0.35, BorderSizePixel: 0 }, [
      surface("Panel", theme.panel, 20, { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.88, 0, 0, 290] }, [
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
      ]),
    ])];
  },

  menu: (c) => {
    const { brief, theme } = c;
    return [surface("Root", [shade(theme.panel[0], 1.05), theme.dim], 0, { Size: [1, 0, 1, 0] }, [
      clear("Column", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.86, 0, 0.92, 0] }, [
        node("UISizeConstraint", "ColumnLimit", { MaxSize: [420, 640] }),
        list("Column", { Padding: [0, 12], HorizontalAlignment: "Center", VerticalAlignment: "Center" }),
        text("Title", brief.title, 56, theme.text, theme.title, { Size: [1, 0, 0.12, 0], LayoutOrder: 0 }, theme.dim),
        ...(brief.subtitle ? [text("Subtitle", brief.subtitle, 18, theme.muted, theme.body, { Size: [1, 0, 0.05, 0], LayoutOrder: 1 })] : []),
        ...brief.buttons.map((b, i) => {
          const s = styleColors(c, b.style ?? (i === 0 ? "primary" : "secondary"));
          return button(`Menu${i + 1}`, b.label, s.colors, s.ink, theme.bold, { Size: [1, 0, 0.12, 0], LayoutOrder: i + 2 }, [{ do: "custom", name: identifier(b.label) }], 22);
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
        surface(`${n}Fill`, colors, 8, { Size: [fill, -6 * fill, 1, -6], Position: [0, 3, 0, 3] }),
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

/** Turn a brief into a styled, validated-shape UI spec. Throws if the brief is incomplete. */
export function designScreen(input: unknown): UiSpec {
  const parsed = Brief.safeParse(input);
  if (!parsed.success) throw new Error("Invalid screen brief:\n" + parsed.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"));
  const brief = parsed.data;
  const ctx: Ctx = { brief, theme: THEMES[brief.theme] };
  const name = `${brief.screen[0]!.toUpperCase()}${brief.screen.slice(1)}Gui`;
  return { schemaVersion: 1, root: node("ScreenGui", name, { ResetOnSpawn: false, IgnoreGuiInset: true, ZIndexBehavior: "Sibling" }, BUILD[brief.screen](ctx)) };
}

const items = (list: Array<[string, string, string, (typeof RARITIES)[number]?, string?]>) => list.map(([icon, name, x, rarity, detail]) => ({ icon, name, price: x, value: x, rarity, detail }));

/** Starter content for each screen: usable with no model at all, and shown to models as the format. */
export const SAMPLES: Record<Screen, z.input<typeof Brief>> = {
  shop: { screen: "shop", title: "Item Shop", subtitle: "New stock every day", theme: "midnight", currency: "1,250", items: items([["⚔️", "Iron Sword", "150", "common", "A dependable blade"], ["🛡️", "Knight Shield", "300", "rare", "Blocks more damage"], ["🧪", "Speed Potion", "90", "common", "Run faster for 30s"], ["🔥", "Flame Staff", "950", "epic", "Sets foes alight"], ["👑", "Royal Crown", "2,400", "legendary", "Shine above all"], ["🏹", "Hunter Bow", "420", "rare", "Long range shots"]]) },
  inventory: { screen: "inventory", title: "Backpack", theme: "gold", items: items([["⚔️", "Sword", "x1", "rare"], ["🧪", "Potion", "x12"], ["🌲", "Wood", "x84"], ["💎", "Gem", "x7", "epic"], ["🐉", "Dragon Egg", "x1", "legendary"], ["🍎", "Apple", "x23"], ["🗝️", "Old Key", "x2", "rare"], ["🧱", "Stone", "x61"]]) },
  rewards: { screen: "rewards", title: "Daily Rewards", subtitle: "Come back tomorrow for more", theme: "candy", items: [["Day 1", "100", "💰"], ["Day 2", "200", "💰"], ["Day 3", "Potion", "🧪"], ["Day 4", "500", "💰"], ["Day 5", "Gem", "💎"], ["Day 6", "900", "💰"], ["Day 7", "Pet", "🐾"]].map(([name, value, icon], i) => ({ name: name!, value, icon, progress: i < 2 ? 1 : 0, rarity: i === 6 ? "legendary" : i === 4 ? "epic" : "common" })) },
  settings: { screen: "settings", title: "Settings", theme: "light", items: [{ name: "Music", detail: "Background soundtrack", value: "on" }, { name: "Sound effects", value: "on" }, { name: "Screen shake", detail: "Camera kick on hits", value: "off" }, { name: "Graphics", value: "High" }] },
  leaderboard: { screen: "leaderboard", title: "Top Players", theme: "neon", items: [["NovaBlade", "48,210"], ["PixelFox", "41,875"], ["IronLark", "39,002"], ["MossyOak", "31,440"], ["Quasar", "28,915"], ["Tangerine", "22,130"]].map(([name, value]) => ({ name: name!, value })) },
  dialog: { screen: "dialog", title: "Level Up!", subtitle: "You reached level 12 and unlocked the Forest Temple.", theme: "gold", items: [{ name: "Star", icon: "🏆", rarity: "legendary" }], buttons: [{ label: "Later" }, { label: "Explore" }] },
  menu: { screen: "menu", title: "SKY RAIDERS", subtitle: "Season 2", theme: "midnight", buttons: [{ label: "Play" }, { label: "Shop" }, { label: "Settings" }] },
  hud: { screen: "hud", title: "HUD", theme: "forest", currency: "3,480", items: [{ name: "Health", icon: "❤️", value: "80/100", progress: 0.8 }, { name: "Stamina", icon: "⚡", value: "45/100", progress: 0.45 }], buttons: [{ label: "🎒 Bag", style: "secondary" }, { label: "🗺️ Map", style: "secondary" }, { label: "🛒 Shop" }] },
};
