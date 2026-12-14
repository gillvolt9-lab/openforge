import { describe, expect, it } from "vitest";
import { Brief, SAMPLES, SCREENS, THEME_NAMES, designScreen, generateLuau, resolveStyle, lintSpec, validateSpec, type UiNode } from "@openforge/ui-builder";

const all = (n: UiNode): UiNode[] => [n, ...(n.children ?? []).flatMap(all)];

describe("designed screens", () => {
  it("every screen in every theme is a valid spec with no design warnings", () => {
    for (const screen of SCREENS) for (const theme of THEME_NAMES) {
      const spec = designScreen({ ...SAMPLES[screen], theme });
      expect(() => generateLuau(spec), `${screen}/${theme}`).not.toThrow();
      expect(lintSpec(spec), `${screen}/${theme}`).toEqual([]);
    }
  });
  it("keeps gradients off objects that carry text (Roblox tints the text)", () => {
    for (const screen of SCREENS) for (const n of all(designScreen(SAMPLES[screen]).root)) {
      if (n.children?.some((c) => c.class === "UIGradient")) expect(n.props?.Text ?? "", `${screen}/${n.name}`).toBe("");
    }
  });
  it("fits the largest brief, with duplicate names, inside the node limit", () => {
    const items = Array.from({ length: 24 }, () => ({ name: "Same", price: 1 }));
    for (const screen of SCREENS) {
      const brief = { ...SAMPLES[screen], items: screen === "battlepass" || screen === "levels" || screen === "quests" ? items.slice(0, 24) : items, buttons: Array.from({ length: 5 }, () => ({ label: "Go" })) };
      expect(() => validateSpec(designScreen(brief)), screen).not.toThrow();
    }
  });
  it("stays under Studio's 200,000 character script limit at full size", () => {
    const items = Array.from({ length: 24 }, () => ({ name: "A long item name here", icon: "⚔️", rarity: "legendary", badge: "NEW", progress: 1, price: "99,999", detail: "A fairly long description line" }));
    for (const screen of SCREENS) expect(generateLuau(designScreen({ ...SAMPLES[screen], items })).buildScript.length, screen).toBeLessThan(200_000);
  });
  it("says what is missing", () => {
    expect(() => designScreen({ screen: "shop", title: "x" })).toThrow(/items/);
    expect(() => designScreen({ screen: "menu", title: "x" })).toThrow(/buttons/);
    expect(Brief.parse({ screen: "shop", title: "x", theme: "nope", items: [{ name: "a", price: 5 }] })).toMatchObject({ items: [{ price: "5" }] });
    expect(Brief.parse({ screen: "shop", title: "x", theme: "nope", items: [{ name: "a" }] }).theme).toBeUndefined();
  });
  it("uses a custom accent and an uploaded icon", () => {
    const json = JSON.stringify(designScreen({ screen: "shop", title: "x", accent: "#112233", items: [{ name: "a", icon: "rbxassetid://123" }] }));
    expect(json).toContain("rbxassetid://123");
    expect(json).toContain("#0E1C2A"); // accent shaded for the bottom of the gradient
  });
  it("never emits emoji that Roblox cannot draw", () => {
    const json = JSON.stringify(designScreen({ screen: "shop", title: "x 🪙", currency: "5", items: [{ name: "Log 🪵", icon: "🪙", price: 1 }] }));
    expect(json).not.toMatch(/[\u{1FA70}-\u{1FAFF}✕]/u);
  });
  it("releases a press back to the hovered look without losing position", () => {
    const rt = generateLuau(designScreen(SAMPLES.dialog)).runtimeScript!;
    expect(rt).toContain("table.clone(base)");
  });
  it("animates the screens: entrances replay, loops and hover growth are emitted", () => {
    const rt = generateLuau(designScreen(SAMPLES.reveal)).runtimeScript!;
    for (const call of ["spin(find(\"Rays\")", "pulse(find(\"Glow\")", "shine(find(\"Collect\")", "pop(find(\"Prize\")", "start()", "Scale = to"]) expect(rt).toContain(call);
    expect(generateLuau(designScreen(SAMPLES.shop)).runtimeScript).toContain("countup(find(\"CurrencyText\")");
  });
  it("only lets text count up", () => {
    const bad = { schemaVersion: 1, root: { class: "ScreenGui", name: "G", children: [{ class: "Frame", name: "F", animate: [{ type: "countup" }] }] } };
    expect(() => validateSpec(bad)).toThrow(/countup needs a text element/);
  });
  it("varies unspecified choices with the title, and is repeatable", () => {
    const looks = ["Pet Shop", "Sword Smith", "Space Market", "Candy Cart", "Potion Lab", "Gem Vault"].map((title) => resolveStyle({ screen: "shop", title, items: [{ name: "a" }] }));
    expect(new Set(looks.map((l) => `${l.theme}/${l.header}/${l.corners}`)).size).toBeGreaterThan(3);
    expect(resolveStyle({ screen: "shop", title: "Pet Shop", items: [{ name: "a" }] })).toEqual(looks[0]);
  });
  it("lets the caller steer look, layout, colours, motion and draw its own icon", () => {
    const base = { ...SAMPLES.shop, items: SAMPLES.shop.items!.slice(0, 3) };
    const names = (spec: ReturnType<typeof designScreen>) => all(spec.root).map((n) => n.name);
    expect(names(designScreen({ ...base, style: { layout: "list" } }))).toContain("Card1Name");
    expect(names(designScreen({ ...base, style: { layout: "feature" } }))).toContain("Hero");
    const custom = JSON.stringify(designScreen({ ...base, items: [{ name: "Orb", art: [{ x: 50, y: 50, w: 80, h: 80, color: "#123456", round: 0.5 }] }], style: { colors: { outline: "#ABCDEF" }, motion: "none", look: "clean" } }));
    expect(custom).toContain("#123456");
    expect(custom).toContain("#ABCDEF");
    expect(custom).not.toContain('"animate"');
  });
  it("applies exact overrides and rejects invalid ones", () => {
    const spec = designScreen({ ...SAMPLES.shop, overrides: [{ name: "Title", props: { TextColor3: "#00FF00" } }, { name: "Card2", remove: true }] });
    expect(all(spec.root).find((n) => n.name === "Title")!.props!.TextColor3).toBe("#00FF00");
    expect(all(spec.root).some((n) => n.name === "Card2")).toBe(false);
    expect(() => designScreen({ ...SAMPLES.shop, overrides: [{ name: "Title", props: { TextColor3: "green" } }] })).toThrow(/Invalid UI spec/);
  });
});
