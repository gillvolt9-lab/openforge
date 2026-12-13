import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Project } from "@openforge/core";
import { AssetStore, GenerationEngine, MockImageProvider, MockModel3DProvider, type Model3DProvider } from "@openforge/generation-engine";
import { findBlender } from "@openforge/model-tools";
import { tmpDir } from "./helpers.js";

describe("3D generation through the engine", () => {
  const mk = () => {
    const project = Project.open(tmpDir(), { init: true });
    const store = new AssetStore(project);
    const engine = new GenerationEngine(store, { retryBaseDelayMs: 1 });
    engine.register(new MockImageProvider(), { default: true });
    engine.register(new MockModel3DProvider(), { default: true });
    return { project, store, engine };
  };
  it("produces a valid GLB asset with measured geometry and keeps image default separate", async () => {
    const { project, engine, store } = mk();
    const done = await engine.waitFor(engine.submitModel({ prompt: "wooden crate", count: 2 }).id);
    expect(done).toMatchObject({ status: "succeeded", kind: "model3d", provider: "mock-3d" });
    const a = done.assets[0]!;
    expect(a).toMatchObject({ category: "model3d", format: "glb", synthetic: true });
    expect(a.geometry).toMatchObject({ meshes: 1, triangles: 12, vertices: 24, materials: 1 });
    expect(a.geometry!.sizeMeters!.every((s) => s >= 0.5 && s <= 3)).toBe(true);
    expect(fs.existsSync(path.join(project.root, a.file))).toBe(true);
    expect(store.verify(a)).toBe(true);
    const img = await engine.waitFor(engine.submitImage({ prompt: "x", size: 16 }).id);
    expect(img.provider).toBe("mock");
  });
  it("rejects image requests to a 3D-only provider and vice versa", () => {
    const { engine } = mk();
    expect(() => engine.submitImage({ prompt: "x", provider: "mock-3d" })).toThrow(/does not support image/);
    expect(() => engine.submitModel({ prompt: "x", provider: "mock" })).toThrow(/does not support 3D/);
  });
  it("fails the job when a provider returns a corrupt GLB", async () => {
    const { engine, store } = mk();
    const bad: Model3DProvider = {
      capabilities: () => ({ id: "bad3d", displayName: "bad", synthetic: false, assetCategories: ["model3d"], models: [], supportsCancel: false, requiresCredentials: false }),
      testConnection: async () => ({ ok: true, message: "" }),
      generateModel: async () => ({ files: [{ data: new Uint8Array(40), format: "glb", model: "m", category: "model3d", license: { name: "x" } }] }),
    };
    engine.register(bad);
    const done = await engine.waitFor(engine.submitModel({ prompt: "x", provider: "bad3d" }).id);
    expect(done.status).toBe("failed");
    expect(store.list()).toHaveLength(0);
  });
});

describe("3D tools over MCP", () => {
  const STDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../servers/gateway/dist/stdio.js");
  const clients: Client[] = [];
  afterAll(async () => { for (const c of clients) await c.close(); });
  it("generates, inspects and (with Blender) cleans up into a new derived version", async () => {
    const root = tmpDir();
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [STDIO, "--project", root, "--init", "--allow", "read,modify"], env: { ...(process.env as Record<string, string>), OPENFORGE_STATE_DIR: tmpDir("of-st-") }, stderr: "pipe" }));
    clients.push(c);
    const call = async (name: string, args: object = {}) => { const r = await c.callTool({ name, arguments: args }); return { isError: r.isError === true, body: JSON.parse((r.content as { text: string }[])[0]!.text) }; };

    const gen = await call("openforge_generate_model", { prompt: "vault door" });
    const asset = gen.body.assets[0];
    expect(asset).toMatchObject({ provider: "mock-3d", synthetic: true, format: "glb" });

    const insp = await call("openforge_inspect_model", { assetId: asset.id });
    expect(insp.body).toMatchObject({ triangles: 12, vertices: 24 });
    expect((await call("openforge_inspect_model", {})).isError).toBe(true);
    expect((await call("openforge_inspect_model", { path: "../../etc/passwd" })).body.error.code).toBe("path_denied");

    return asset;
  }, 120_000);

  it.skipIf(!findBlender())("cleans up through MCP into a new derived version (real Blender)", async () => {
    const root = tmpDir();
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [STDIO, "--project", root, "--init", "--allow", "read,modify"], env: { ...(process.env as Record<string, string>), OPENFORGE_STATE_DIR: tmpDir("of-st-") }, stderr: "pipe" }));
    clients.push(c);
    const call = async (name: string, args: object = {}) => { const r = await c.callTool({ name, arguments: args }); return { isError: r.isError === true, body: JSON.parse((r.content as { text: string }[])[0]!.text) }; };
    const asset = (await call("openforge_generate_model", { prompt: "vault door" })).body.assets[0];
    const clean = await call("openforge_cleanup_model", { assetId: asset.id });
    expect(clean.isError).toBe(false);
    expect(clean.body.asset).toMatchObject({ derivedFrom: asset.id, version: 2, provider: "blender-cleanup", approval: "pending" });
    expect(clean.body.report.trianglesAfter).toBe(12);
    const again = await call("openforge_inspect_model", { assetId: clean.body.asset.id });
    expect(again.body.triangles).toBe(12);
    const list = await call("openforge_list_assets");
    expect(list.body).toHaveLength(2);
  }, 120_000);
});
