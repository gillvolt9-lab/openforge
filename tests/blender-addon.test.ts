import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { AssetStore } from "@openforge/generation-engine";
import { findBlender } from "@openforge/model-tools";
import { tmpDir } from "./helpers.js";

const blender = findBlender();

describe.skipIf(!blender)("Blender add-on (real Blender, headless)", () => {
  it("inspects, decimates and hands meshes to a project that OpenForge can import", () => {
    const project = Project.open(tmpDir(), { init: true });
    const script = path.resolve(import.meta.dirname, "../integrations/blender-addon/test_addon.py");
    const out = execFileSync(blender!, ["-b", "--factory-startup", "--python-exit-code", "1", "--python", script, "--", project.root], { encoding: "utf8" });
    expect(out).toContain("OPENFORGE_ADDON_OK");
    const inbox = path.join(project.root, ".openforge", "inbox");
    const file = path.join(inbox, "Orb-Test.glb");
    const { asset } = new AssetStore(project).importFile(fs.readFileSync(file), file);
    expect(asset).toMatchObject({ category: "model3d", format: "glb", provider: "import" });
    expect(asset.geometry!.triangles).toBeGreaterThan(100);
    expect(asset.geometry!.triangles).toBeLessThan(2000);
  }, 120_000);
});
