import { CLASSES } from "./props.js";
import { validateSpec, type UiNode } from "./schema.js";

export interface Warning { node: string; message: string }

/** Non-blocking design checks (mobile touch targets, scaling, legibility). */
export function lintSpec(input: unknown): Warning[] {
  const { spec } = validateSpec(input);
  const out: Warning[] = [];
  const udim2 = (v: unknown) => (Array.isArray(v) ? (v as number[]) : undefined);
  const walk = (node: UiNode, isTop: boolean) => {
    const def = CLASSES[node.class]!;
    const size = udim2(node.props?.Size);
    const kids = node.children ?? [];
    const constrained = kids.some((c) => c.class === "UIAspectRatioConstraint" || c.class === "UISizeConstraint");
    if (def.gui && isTop && size && size[0] === 0 && size[2] === 0 && !constrained) {
      out.push({ node: node.name, message: "Top-level element is pixel-sized on both axes, so it will not scale across screen sizes. Use scale or add a size constraint." });
    }
    if (def.button && size && size[0] === 0 && size[2] === 0 && (size[1]! < 44 || size[3]! < 44)) {
      out.push({ node: node.name, message: "Button is smaller than 44px on an axis; this is hard to tap on mobile." });
    }
    const isText = node.class === "TextLabel" || node.class === "TextButton";
    if (isText && (node.props?.TextSize === undefined || node.props?.Font === undefined)) {
      out.push({ node: node.name, message: "TextSize/Font not set: instances created with Instance.new use size 8 and the Legacy font. Set both explicitly." });
    }
    const ts = node.props?.TextSize;
    if (typeof ts === "number" && ts < 12) out.push({ node: node.name, message: `TextSize ${ts} is likely unreadable on small screens.` });
    if (node.props?.TextScaled === true && !kids.some((c) => c.class === "UITextSizeConstraint")) {
      out.push({ node: node.name, message: "TextScaled without a UITextSizeConstraint can produce huge or tiny text." });
    }
    if ((node.class === "ImageLabel" || node.class === "ImageButton") && !node.props?.Image) {
      out.push({ node: node.name, message: "No Image set; this element will render blank until an asset id is assigned." });
    }
    for (const c of kids) walk(c, false);
  };
  for (const c of spec.root.children ?? []) walk(c, true);
  return out;
}
