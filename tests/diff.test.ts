import { describe, expect, it } from "vitest";
import { lineDiff } from "../apps/desktop/src/renderer/pages/diff.js";

describe("script approval diff", () => {
  it("marks removed and added lines and keeps the rest", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd").map((l) => l.kind + l.text)).toEqual([" a", "-b", "+B", " c", "+d"]);
  });
});
