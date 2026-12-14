import { describe, expect, it } from "vitest";
import { Brief, SAMPLES, SCREENS, THEME_NAMES, designScreen, generateLuau, lintSpec, validateSpec, type UiNode } from "@openforge/ui-builder";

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
      const brief = { ...SAMPLES[screen], items, buttons: Array.from({ length: 5 }, () => ({ label: "Go" })) };
      expect(() => validateSpec(designScreen(brief)), screen).not.toThrow();
    }
  });
  it("says what is missing", () => {
    expect(() => designScreen({ screen: "shop", title: "x" })).toThrow(/items/);
    expect(() => designScreen({ screen: "menu", title: "x" })).toThrow(/buttons/);
    expect(Brief.parse({ screen: "shop", title: "x", theme: "nope", items: [{ name: "a", price: 5 }] })).toMatchObject({ theme: "midnight", items: [{ price: "5" }] });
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
});
