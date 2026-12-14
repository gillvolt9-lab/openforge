/**
 * Original game icons drawn from plain Roblox GuiObjects, so they need no uploaded image and share one
 * style: flat fills, a thick dark outline and a single hard highlight. Coordinates are percentages of a
 * square box; each shape is centred on (x, y).
 */
import type { UiNode } from "./schema.js";

interface Shape {
  x: number; y: number; w: number; h: number;
  color?: string;
  /** Corner radius as a share of the shorter side (0.5 is a circle or pill). */
  round?: number;
  rotate?: number;
  /** Outline thickness in pixels; 0 for highlights. */
  line?: number;
  /** Draw only the outline, in `color` (rings, shackles, handles). */
  ring?: number;
  text?: string;
}

const hi = (x: number, y: number, w: number, h: number, rotate = 0): Shape => ({ x, y, w, h, color: "#FFFFFF", round: 0.5, rotate, line: 0 });

const ICONS: Record<string, Shape[]> = {
  coin: [{ x: 50, y: 50, w: 86, h: 86, color: "#FFC93C", round: 0.5 }, { x: 50, y: 50, w: 60, h: 60, color: "#F2A413", round: 0.5, line: 0 }, { x: 50, y: 50, w: 46, h: 46, color: "#FFF3C4", line: 0, text: "$" }, hi(32, 30, 18, 8, -45)],
  gem: [{ x: 50, y: 50, w: 58, h: 58, color: "#35C7F4", round: 0.14, rotate: 45 }, { x: 50, y: 50, w: 32, h: 32, color: "#8BE4FF", round: 0.12, rotate: 45, line: 0 }, hi(36, 36, 16, 7, -45)],
  sword: [{ x: 58, y: 40, w: 66, h: 17, color: "#DCE6F2", round: 0.4, rotate: -45 }, { x: 58, y: 40, w: 52, h: 5, color: "#FFFFFF", round: 0.5, rotate: -45, line: 0 }, { x: 34, y: 66, w: 40, h: 12, color: "#FFC93C", round: 0.4, rotate: 45 }, { x: 24, y: 76, w: 22, h: 12, color: "#8A5A34", round: 0.3, rotate: -45 }, { x: 15, y: 85, w: 15, h: 15, color: "#FFC93C", round: 0.5 }],
  shield: [{ x: 50, y: 50, w: 72, h: 80, color: "#3D7BF2", round: 0.3 }, { x: 50, y: 48, w: 46, h: 54, color: "#6FA8FF", round: 0.3, line: 0 }, { x: 50, y: 49, w: 12, h: 58, color: "#FFC93C", round: 0.4, line: 2 }, { x: 50, y: 42, w: 40, h: 12, color: "#FFC93C", round: 0.4, line: 2 }],
  potion: [{ x: 50, y: 26, w: 26, h: 30, color: "#CFE9F5", round: 0.15 }, { x: 50, y: 63, w: 68, h: 66, color: "#CFE9F5", round: 0.46 }, { x: 50, y: 68, w: 56, h: 48, color: "#5BE37D", round: 0.46, line: 0 }, { x: 50, y: 11, w: 34, h: 14, color: "#B9824A", round: 0.25 }, hi(34, 56, 10, 20, 30)],
  heart: [{ x: 50, y: 58, w: 46, h: 46, color: "#FF4D6A", round: 0.1, rotate: 45 }, { x: 35, y: 42, w: 44, h: 44, color: "#FF4D6A", round: 0.5 }, { x: 65, y: 42, w: 44, h: 44, color: "#FF4D6A", round: 0.5 }, { x: 50, y: 52, w: 38, h: 34, color: "#FF4D6A", round: 0.2, line: 0 }, hi(30, 34, 16, 9, -35)],
  key: [{ x: 33, y: 34, w: 44, h: 44, color: "#FFC93C", round: 0.5 }, { x: 33, y: 34, w: 16, h: 16, color: "#8A5A10", round: 0.5, line: 2 }, { x: 60, y: 61, w: 52, h: 15, color: "#FFC93C", round: 0.3, rotate: 45 }, { x: 71, y: 84, w: 14, h: 20, color: "#FFC93C", round: 0.2, rotate: 45 }, { x: 84, y: 71, w: 14, h: 20, color: "#FFC93C", round: 0.2, rotate: 45 }],
  chest: [{ x: 50, y: 34, w: 84, h: 38, color: "#B5703A", round: 0.42 }, { x: 50, y: 66, w: 84, h: 44, color: "#96582A", round: 0.1 }, { x: 50, y: 48, w: 88, h: 11, color: "#FFC93C", round: 0.3 }, { x: 50, y: 53, w: 20, h: 26, color: "#FFC93C", round: 0.25 }, { x: 50, y: 55, w: 6, h: 10, color: "#5A3A10", round: 0.5, line: 0 }],
  crown: [{ x: 23, y: 45, w: 28, h: 28, color: "#FFC93C", round: 0.12, rotate: 45 }, { x: 50, y: 37, w: 34, h: 34, color: "#FFC93C", round: 0.12, rotate: 45 }, { x: 77, y: 45, w: 28, h: 28, color: "#FFC93C", round: 0.12, rotate: 45 }, { x: 50, y: 66, w: 78, h: 34, color: "#FFC93C", round: 0.14 }, { x: 50, y: 66, w: 16, h: 16, color: "#FF4D6A", round: 0.5, line: 2 }, { x: 25, y: 68, w: 11, h: 11, color: "#35C7F4", round: 0.5, line: 2 }, { x: 75, y: 68, w: 11, h: 11, color: "#35C7F4", round: 0.5, line: 2 }],
  bolt: [{ x: 56, y: 30, w: 30, h: 52, color: "#FFD93C", round: 0.12, rotate: 28 }, { x: 44, y: 68, w: 28, h: 52, color: "#FFD93C", round: 0.12, rotate: 28 }, { x: 50, y: 49, w: 50, h: 18, color: "#FFD93C", round: 0.2, rotate: -12 }, hi(57, 27, 7, 24, 28)],
  gift: [{ x: 50, y: 66, w: 70, h: 50, color: "#FF5D6C", round: 0.1 }, { x: 50, y: 39, w: 82, h: 20, color: "#FF7C88", round: 0.2 }, { x: 50, y: 62, w: 16, h: 62, color: "#FFD93C", round: 0.1, line: 2 }, { x: 37, y: 22, w: 26, h: 18, color: "#FFD93C", round: 0.5, rotate: 25 }, { x: 63, y: 22, w: 26, h: 18, color: "#FFD93C", round: 0.5, rotate: -25 }],
  bow: [{ x: 60, y: 30, w: 14, h: 52, color: "#A8693A", round: 0.5, rotate: -34 }, { x: 60, y: 70, w: 14, h: 52, color: "#A8693A", round: 0.5, rotate: 34 }, { x: 44, y: 50, w: 4, h: 82, color: "#EAF2FF", round: 0.5, line: 1 }, { x: 50, y: 50, w: 74, h: 7, color: "#D9B48A", round: 0.4, line: 1.5 }, { x: 87, y: 50, w: 16, h: 16, color: "#DCE6F2", round: 0.12, rotate: 45 }, { x: 14, y: 50, w: 14, h: 14, color: "#FF5D6C", round: 0.2, rotate: 45 }],
  // two shapes, for coins repeated on every price button
  token: [{ x: 50, y: 50, w: 90, h: 90, color: "#FFC93C", round: 0.5 }, { x: 50, y: 50, w: 44, h: 44, color: "#F2A413", round: 0.5, line: 0 }],
  lock: [{ x: 50, y: 36, w: 42, h: 46, color: "#C9D2E0", round: 0.5, ring: 9 }, { x: 50, y: 65, w: 68, h: 50, color: "#FFC93C", round: 0.18 }, { x: 50, y: 61, w: 16, h: 16, color: "#5A3A10", round: 0.5, line: 0 }, { x: 50, y: 74, w: 8, h: 18, color: "#5A3A10", round: 0.4, line: 0 }],
  trophy: [{ x: 22, y: 35, w: 28, h: 28, color: "#FFC93C", round: 0.5, ring: 6 }, { x: 78, y: 35, w: 28, h: 28, color: "#FFC93C", round: 0.5, ring: 6 }, { x: 50, y: 39, w: 56, h: 54, color: "#FFC93C", round: 0.34 }, { x: 50, y: 70, w: 14, h: 18, color: "#F2A413", round: 0.1 }, { x: 50, y: 84, w: 46, h: 14, color: "#96582A", round: 0.25 }, hi(38, 31, 9, 24, 15)],
  bag: [{ x: 50, y: 30, w: 40, h: 40, color: "#8A5A34", round: 0.5, ring: 7 }, { x: 50, y: 63, w: 72, h: 62, color: "#D9574A", round: 0.3 }, { x: 50, y: 46, w: 72, h: 26, color: "#F06B5C", round: 0.4 }, { x: 50, y: 56, w: 18, h: 16, color: "#FFC93C", round: 0.3, line: 2 }],
  flame: [{ x: 50, y: 50, w: 46, h: 46, color: "#FF7A2F", round: 0.12, rotate: 45 }, { x: 50, y: 64, w: 62, h: 58, color: "#FF7A2F", round: 0.5 }, { x: 50, y: 62, w: 26, h: 26, color: "#FFD93C", round: 0.12, rotate: 45, line: 0 }, { x: 50, y: 71, w: 34, h: 32, color: "#FFD93C", round: 0.5, line: 0 }],
};

/** Which drawn icon stands in for an emoji a person or model typed. */
const FROM_EMOJI: Record<string, keyof typeof ICONS> = {
  "💰": "coin", "💵": "coin", "💎": "gem", "💠": "gem", "⚔️": "sword", "⚔": "sword", "🗡️": "sword", "🗡": "sword", "🛡️": "shield", "🛡": "shield",
  "🧪": "potion", "⚗️": "potion", "❤️": "heart", "❤": "heart", "♥️": "heart", "🗝️": "key", "🗝": "key", "🔑": "key", "🧰": "chest", "📦": "chest", "👑": "crown",
  "⚡": "bolt", "⚡️": "bolt", "🎁": "gift", "🔒": "lock", "🏆": "trophy", "🥇": "trophy", "🎒": "bag", "👜": "bag", "🔥": "flame", "🏹": "bow",
};

export const ICON_NAMES = Object.keys(ICONS);

export type IconShape = Shape;

/** An icon from shapes: a built-in name or emoji, or shapes someone drew for their own item. */
export function drawnIcon(name: string, key: string, ink: string, custom?: Shape[]): UiNode | undefined {
  const shapes = custom?.length ? custom : ICONS[key] ?? ICONS[FROM_EMOJI[key] ?? ""];
  if (!shapes) return undefined;
  const children: UiNode[] = shapes.map((s, i) => {
    const id = `${name}S${i + 1}`;
    const kids: UiNode[] = [{ class: "UICorner", name: `${id}Corner`, props: { CornerRadius: [s.round ?? 0, 0] } }];
    const line = s.ring ?? s.line ?? 2.5;
    // a ring is a transparent shape whose thick outline is the object, edged by its neighbour shapes
    if (line > 0) kids.push({ class: "UIStroke", name: `${id}Line`, props: { Color: s.ring ? s.color! : ink, Thickness: line, ApplyStrokeMode: "Border" } });
    const props = { AnchorPoint: [0.5, 0.5], Position: [s.x / 100, 0, s.y / 100, 0], Size: [s.w / 100, 0, s.h / 100, 0], Rotation: s.rotate ?? 0, BackgroundColor3: s.color ?? ink, BackgroundTransparency: s.ring ? 1 : s.line === 0 && s.color === "#FFFFFF" ? 0.35 : 0, BorderSizePixel: 0, ZIndex: i + 2 };
    if (s.text) return { class: "TextLabel", name: id, props: { ...props, BackgroundTransparency: 1, Text: s.text, TextScaled: true, TextSize: 40, Font: "FredokaOne", TextColor3: s.color ?? ink }, children: [{ class: "UITextSizeConstraint", name: `${id}Limit`, props: { MinTextSize: 6, MaxTextSize: 80 } }, { class: "UIStroke", name: `${id}Edge`, props: { Color: ink, Thickness: 1.5, ApplyStrokeMode: "Contextual" } }] };
    return { class: "Frame", name: id, props, children: kids };
  });
  return {
    class: "Frame", name, props: { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.84, 0, 0.84, 0], BackgroundTransparency: 1, BorderSizePixel: 0, ZIndex: 2 },
    children: [{ class: "UIAspectRatioConstraint", name: `${name}Square`, props: { AspectRatio: 1 } }, ...children],
  };
}
