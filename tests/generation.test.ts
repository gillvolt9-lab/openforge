import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { AssetStore, GenerationEngine, MockImageProvider, ProviderError, readPngSize, type ImageProvider } from "@openforge/generation-engine";
import { tmpDir } from "./helpers.js";

function setup(opts: ConstructorParameters<typeof MockImageProvider>[0] = {}, engineOpts = {}) {
  const project = Project.open(tmpDir(), { init: true });
  const store = new AssetStore(project);
  const engine = new GenerationEngine(store, { retryBaseDelayMs: 1, ...engineOpts });
  engine.register(new MockImageProvider(opts), { default: true });
  return { project, store, engine };
}

describe("GenerationEngine + mock provider", () => {
  it("generates a real, valid PNG and records a synthetic asset", async () => {
    const { project, store, engine } = setup();
    const job = engine.submitImage({ prompt: "dark gold inventory icon", aspectRatio: "16:9", size: 256, count: 2 });
    const done = await engine.waitFor(job.id);
    expect(done.status).toBe("succeeded");
    expect(done.assets).toHaveLength(2);
    const a = done.assets[0]!;
    expect(a).toMatchObject({ provider: "mock", synthetic: true, approval: "pending", format: "png", width: 256, height: 144 });
    const bytes = fs.readFileSync(path.join(project.root, a.file));
    expect(readPngSize(bytes)).toEqual({ width: 256, height: 144 });
    expect(store.verify(a)).toBe(true);
    expect(store.list()).toHaveLength(2);
  });
  it("is deterministic for the same prompt+seed", async () => {
    const { engine } = setup();
    const r = { prompt: "same", size: 32, seed: 5 };
    const a = await engine.waitFor(engine.submitImage(r).id);
    const b = await engine.waitFor(engine.submitImage(r).id);
    expect(a.assets[0]!.sha256).toBe(b.assets[0]!.sha256);
  });
  it("retries transient provider errors", async () => {
    const { engine } = setup({ failFirst: 2 });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x", size: 16 }).id);
    expect(done.status).toBe("succeeded");
    expect(done.attempts).toBe(3);
  });
  it("fails after exhausting retries", async () => {
    const { engine } = setup({ failFirst: 10 }, { maxAttempts: 2 });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x", size: 16 }).id);
    expect(done).toMatchObject({ status: "failed", attempts: 2 });
  });
  it("cancels a running job", async () => {
    const { engine } = setup({ stepDelayMs: 200 });
    const job = engine.submitImage({ prompt: "slow", size: 16, count: 6 });
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.cancel(job.id)).toBe(true);
    expect((await engine.waitFor(job.id)).status).toBe("cancelled");
    expect(engine.cancel(job.id)).toBe(false);
  });
  it("rejects invalid requests and unknown providers before queuing", () => {
    const { engine } = setup();
    expect(() => engine.submitImage({ prompt: "" })).toThrow();
    expect(() => engine.submitImage({ prompt: "x", provider: "nope" })).toThrow(/Unknown provider/);
    expect(() => engine.submitImage({ prompt: "x", model: "gpt-9" })).toThrow(/no model/);
  });
  it("fails the job when a provider returns an invalid PNG", async () => {
    const { store } = setup();
    const engine = new GenerationEngine(store);
    const bad: ImageProvider = {
      capabilities: () => ({ id: "bad", displayName: "bad", synthetic: false, assetCategories: ["image"], models: ["m"], supportsCancel: false, requiresCredentials: false }),
      testConnection: async () => ({ ok: true, message: "" }),
      generateImage: async () => ({ files: [{ data: new Uint8Array([1, 2, 3]), format: "png", model: "m", category: "image", license: { name: "x" } }] }),
    };
    engine.register(bad, { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x" }).id);
    expect(done.status).toBe("failed");
    expect(done.error).toMatch(/not a valid PNG/);
    expect(store.list()).toHaveLength(0);
  });
  it("does not retry non-retryable provider errors", async () => {
    const { store } = setup();
    const engine = new GenerationEngine(store);
    let calls = 0;
    engine.register({
      capabilities: () => ({ id: "p", displayName: "p", synthetic: false, assetCategories: ["image"], models: [], supportsCancel: false, requiresCredentials: true }),
      testConnection: async () => ({ ok: false, message: "no key" }),
      generateImage: async () => { calls++; throw new ProviderError("401 unauthorized", false); },
    }, { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x" }).id);
    expect(done.status).toBe("failed");
    expect(calls).toBe(1);
  });
});
