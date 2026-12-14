import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Project, UsageLedger } from "@openforge/core";
import { AssetStore, GenerationEngine, MockImageProvider, SpendLimitError, encodePng } from "@openforge/generation-engine";
import { ComfyUiProvider, ProviderConfigFile, CompositeCredentialStore, EnvCredentialStore, MacKeychainStore, OpenAiImageProvider, buildProviders, fillWorkflow, loadProviderConfig, saveProviderConfig } from "@openforge/providers";
import fs from "node:fs";
import path from "node:path";
import { tmpDir } from "./helpers.js";

const png = (w = 4, h = 4) => encodePng(w, h, new Uint8Array(w * h * 4).fill(200));
const servers: http.Server[] = [];
afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

async function serve(handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void): Promise<string> {
  const s = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => handler(req, b, res));
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const setup = (provider: ConstructorParameters<typeof GenerationEngine>[1] = {}) => {
  const project = Project.open(tmpDir(), { init: true });
  return { project, store: new AssetStore(project), mk: (store: AssetStore) => new GenerationEngine(store, { retryBaseDelayMs: 1, ...provider }) };
};

describe("OpenAI adapter (against a local fake that mimics the documented API)", () => {
  const KEY = "sk-test-SECRETSECRET1234";
  it("sends the documented request and stores the returned PNG", async () => {
    const seen: { auth?: string; body?: any; url?: string } = {};
    const base = await serve((req, body, res) => {
      seen.auth = req.headers.authorization; seen.url = req.url; seen.body = JSON.parse(body);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ b64_json: png(8, 6).toString("base64") }, { b64_json: png(8, 6).toString("base64") }] }));
    });
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new OpenAiImageProvider({ apiKey: KEY, model: "test-model", baseUrl: base, pricePerImageUsd: 0.04 }), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "gold icon", negativePrompt: "neon", aspectRatio: "16:9", count: 2 }).id);
    expect(done.status).toBe("succeeded");
    expect(seen.url).toBe("/v1/images/generations");
    expect(seen.auth).toBe(`Bearer ${KEY}`);
    expect(seen.body).toMatchObject({ model: "test-model", n: 2, size: "1536x1024" });
    expect(seen.body.prompt).toContain("Avoid: neon");
    expect(done.assets[0]).toMatchObject({ provider: "openai", synthetic: false, width: 8, height: 6, license: { name: "provider-terms" } });
    expect(done.usage?.estimatedCostUsd).toBeCloseTo(0.08);
  });
  it("does not retry auth errors, and never leaks the key into job errors or the asset store", async () => {
    let calls = 0;
    const base = await serve((_r, _b, res) => { calls++; res.writeHead(401).end(`bad key ${KEY}`); });
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: base }), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x" }).id);
    expect(done.status).toBe("failed");
    expect(calls).toBe(1);
    expect(done.error).toContain("HTTP 401");
    expect(done.error).not.toContain(KEY);
  });
  it("retries 429 then succeeds", async () => {
    let calls = 0;
    const base = await serve((_r, _b, res) => {
      if (++calls < 3) return void res.writeHead(429).end("slow down");
      res.writeHead(200).end(JSON.stringify({ data: [{ b64_json: png().toString("base64") }] }));
    });
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: base }), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x" }).id);
    expect(done).toMatchObject({ status: "succeeded", attempts: 3 });
  });
  it("fails the job when the provider returns non-image data", async () => {
    const base = await serve((_r, _b, res) => void res.writeHead(200).end(JSON.stringify({ data: [{ b64_json: Buffer.from("not an image").toString("base64") }] })));
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: base }), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "x" }).id);
    expect(done.status).toBe("failed");
    expect(store.list()).toHaveLength(0);
  });
  it("requires key + model, refuses plain-http remote hosts, and reports connection status", async () => {
    expect(() => new OpenAiImageProvider({ apiKey: "", model: "m" })).toThrow(/API key/);
    expect(() => new OpenAiImageProvider({ apiKey: KEY, model: "" })).toThrow(/model/);
    expect(() => new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: "http://example.com" })).toThrow(/https/);
    const ok = await serve((_r, _b, res) => void res.writeHead(200).end("{}"));
    expect((await new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: ok }).testConnection()).ok).toBe(true);
    const no = await serve((_r, _b, res) => void res.writeHead(401).end(`nope ${KEY}`));
    const bad = await new OpenAiImageProvider({ apiKey: KEY, model: "m", baseUrl: no }).testConnection();
    expect(bad.ok).toBe(false);
    expect(bad.message).not.toContain(KEY);
  });
});

describe("ComfyUI adapter (against a local fake of the documented routes)", () => {
  const workflow = { "3": { class_type: "KSampler", inputs: { seed: "{{seed}}", positive: "{{prompt}}", negative: "{{negative}}", batch: "{{batch}}" } }, "5": { inputs: { width: "{{width}}", height: "{{height}}" } } };
  it("fills placeholders without turning numbers into strings", () => {
    expect(fillWorkflow(workflow, { prompt: "p", negative: "", seed: 7, width: 512, height: 512, batch: 1 })).toMatchObject({ "3": { inputs: { seed: 7, positive: "p", batch: 1 } }, "5": { inputs: { width: 512 } } });
  });
  it("queues a prompt, polls history, downloads outputs, ignores temp previews", async () => {
    let polls = 0; let queued: any;
    const base = await serve((req, body, res) => {
      const u = new URL(req.url!, "http://x");
      if (u.pathname === "/prompt") { queued = JSON.parse(body); return void res.end(JSON.stringify({ prompt_id: "abc" })); }
      if (u.pathname === "/history/abc") {
        if (++polls < 3) return void res.end("{}");
        return void res.end(JSON.stringify({ abc: { outputs: { "9": { images: [{ filename: "o.png", subfolder: "", type: "output" }, { filename: "t.png", subfolder: "", type: "temp" }] } }, status: { status_str: "success" } } }));
      }
      if (u.pathname === "/view") { expect(u.searchParams.get("type")).toBe("output"); return void res.writeHead(200).end(png(16, 8)); }
      res.writeHead(404).end();
    });
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new ComfyUiProvider({ baseUrl: base, workflow, pollMs: 5 }), { default: true });
    const done = await engine.waitFor(engine.submitImage({ prompt: "crate", aspectRatio: "16:9", size: 256, seed: 42, count: 1 }).id);
    expect(done.status).toBe("succeeded");
    expect(done.assets).toHaveLength(1);
    expect(done.assets[0]).toMatchObject({ provider: "comfyui", synthetic: false, width: 16, height: 8 });
    expect(queued.prompt["3"].inputs).toMatchObject({ seed: 42, positive: "crate" });
    expect(queued.prompt["5"].inputs).toEqual({ width: 256, height: 144 });
  });
  it("interrupts on cancel and fails on ComfyUI errors", async () => {
    let interrupted = false;
    const base = await serve((req, _b, res) => {
      if (req.url === "/prompt") return void res.end(JSON.stringify({ prompt_id: "z" }));
      if (req.url === "/interrupt") { interrupted = true; return void res.end("{}"); }
      res.end("{}"); // history never completes
    });
    const { store, mk } = setup(); const engine = mk(store);
    engine.register(new ComfyUiProvider({ baseUrl: base, workflow, pollMs: 10 }), { default: true });
    const job = engine.submitImage({ prompt: "slow" });
    await new Promise((r) => setTimeout(r, 80));
    expect(engine.cancel(job.id)).toBe(true);
    expect((await engine.waitFor(job.id)).status).toBe("cancelled");
    // The interrupt is fire-and-forget; wait for it to arrive instead of guessing how long that takes.
    await vi.waitFor(() => expect(interrupted).toBe(true), { timeout: 3000 });

    const errBase = await serve((req, _b, res) => {
      if (req.url === "/prompt") return void res.end(JSON.stringify({ prompt_id: "e" }));
      res.end(JSON.stringify({ e: { outputs: {}, status: { status_str: "error" } } }));
    });
    const e2 = mk(store); e2.register(new ComfyUiProvider({ baseUrl: errBase, workflow, pollMs: 5 }), { default: true });
    expect((await e2.waitFor(e2.submitImage({ prompt: "x" }).id)).status).toBe("failed");
  });
  it("refuses non-loopback hosts and workflows without {{prompt}}", () => {
    expect(() => new ComfyUiProvider({ baseUrl: "http://192.168.1.5:8188", workflow })).toThrow(/loopback/);
    expect(() => new ComfyUiProvider({ baseUrl: "http://127.0.0.1:8188", workflow: { a: 1 } })).toThrow(/\{\{prompt\}\}/);
  });
});

describe("spend limits", () => {
  it("blocks a job that would exceed the daily limit and records spend", async () => {
    const base = await serve((_r, _b, res) => void res.end(JSON.stringify({ data: [{ b64_json: png().toString("base64") }] })));
    const project = Project.open(tmpDir(), { init: true });
    const usage = new UsageLedger(project);
    const engine = new GenerationEngine(new AssetStore(project), { usage, spendLimitUsdPerDay: 0.1 });
    engine.register(new OpenAiImageProvider({ apiKey: "sk-test-aaaaaaaaaaaaaaaa", model: "m", baseUrl: base, pricePerImageUsd: 0.04 }), { default: true });
    expect((await engine.waitFor(engine.submitImage({ prompt: "a", count: 1 }).id)).status).toBe("succeeded");
    expect(usage.today()).toBeCloseTo(0.04);
    expect(() => engine.submitImage({ prompt: "b", count: 3 })).toThrow(SpendLimitError);
    expect((await engine.waitFor(engine.submitImage({ prompt: "c", count: 1 }).id)).status).toBe("succeeded");
    expect(usage.byProvider()[0]).toMatchObject({ provider: "openai" });
  });
  it("refuses when a limit is set but the provider has no cost data", () => {
    const project = Project.open(tmpDir(), { init: true });
    const engine = new GenerationEngine(new AssetStore(project), { usage: new UsageLedger(project), spendLimitUsdPerDay: 1 });
    engine.register(new OpenAiImageProvider({ apiKey: "sk-test-aaaaaaaaaaaaaaaa", model: "m" }), { default: true });
    expect(() => engine.submitImage({ prompt: "x" })).toThrow(/no cost data/);
    const mock = new GenerationEngine(new AssetStore(project), { usage: new UsageLedger(project), spendLimitUsdPerDay: 1 });
    mock.register(new MockImageProvider(), { default: true });
    expect(() => mock.submitImage({ prompt: "x", size: 16 })).not.toThrow();
  });
});

describe("credentials and provider config", () => {
  it("reads keys from the environment, never from the config file", async () => {
    const env = new EnvCredentialStore({ OPENFORGE_KEY_OPENAI: "sk-env-1234567890" });
    expect(await env.get("openai")).toBe("sk-env-1234567890");
    expect(await env.get("comfyui")).toBeUndefined();
    const store = new CompositeCredentialStore([env]);
    await expect(store.set("openai", "sk-abcdefghij")).rejects.toThrow(/No writable/);
  });
  it.skipIf(!MacKeychainStore.available())("macOS keychain read of a missing item is undefined, not an error", async () => {
    expect(await new MacKeychainStore().get(`openforge-test-missing-${Date.now()}`)).toBeUndefined();
  });
  it("rejects secrets the keychain writer cannot pass safely", async () => {
    await expect(new MacKeychainStore().set("openai", "abc def;rm -rf /")).rejects.toThrow(/plain API key/);
  });
  it("round-trips config (mode 600), rejects unknown keys, and skips providers lacking credentials", async () => {
    const dir = tmpDir(); const file = path.join(dir, "providers.json");
    saveProviderConfig({ openai: { model: "m" }, spendLimitUsdPerDay: 5 }, file);
    if (process.platform !== "win32") expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(loadProviderConfig(file)).toEqual({ connections: [{ id: "openai", preset: "openai", imageModel: "m" }], spendLimitUsdPerDay: 5 });
    fs.writeFileSync(file, JSON.stringify({ openai: { model: "m", baseUrl: "https://api.openai.com" } }));
    expect(loadProviderConfig(file).connections[0]!.baseUrl).toBe("https://api.openai.com/v1");
    fs.writeFileSync(file, JSON.stringify({ openai: { model: "m", apiKey: "sk-should-not-be-here" } }));
    expect(() => loadProviderConfig(file)).toThrow();
    const built = await buildProviders(ProviderConfigFile.parse({ openai: { model: "m" } }), new EnvCredentialStore({}));
    expect(built.providers).toHaveLength(0);
    expect(built.warnings[0]).toMatch(/no API key/);
    const ok = await buildProviders(ProviderConfigFile.parse({ openai: { model: "m" } }), new EnvCredentialStore({ OPENFORGE_KEY_OPENAI: "sk-env-1234567890" }));
    expect(ok.providers.map((p) => p.capabilities().id)).toEqual(["openai"]);
  });
});

describe("configured provider end-to-end through the MCP gateway", () => {
  it("uses the configured provider by default and never exposes the key to the agent", async () => {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    const KEY = "sk-e2e-VERYSECRETKEY12345";
    const base = await serve((req, _b, res) => {
      if (req.headers.authorization !== `Bearer ${KEY}`) return void res.writeHead(401).end("bad");
      if (req.url !== "/v1/images/generations") return void res.writeHead(404).end("wrong path");
      res.end(JSON.stringify({ data: [{ b64_json: png(16, 16).toString("base64") }] }));
    });
    const cfg = path.join(tmpDir(), "providers.json");
    saveProviderConfig({ openai: { model: "e2e-model", baseUrl: base, pricePerImageUsd: 0.05 }, spendLimitUsdPerDay: 1 }, cfg);
    const stdio = path.resolve(import.meta.dirname, "../servers/gateway/dist/stdio.js");
    const c = new Client({ name: "e2e", version: "1" });
    await c.connect(new StdioClientTransport({
      command: process.execPath, args: [stdio, "--project", tmpDir(), "--init", "--allow", "read,modify"], stderr: "pipe",
      env: { ...(process.env as Record<string, string>), OPENFORGE_PROVIDERS: cfg, OPENFORGE_KEY_OPENAI: KEY, OPENFORGE_STATE_DIR: tmpDir("of-st-") },
    }));
    try {
      const call = async (name: string, args: object = {}) => (await c.callTool({ name, arguments: args })).content as { text: string }[];
      const providers = JSON.parse((await call("openforge_list_providers"))[0]!.text);
      expect(providers.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining(["openai", "mock"]));
      const gen = await call("openforge_generate_image", { prompt: "real path", size: 32 });
      const out = JSON.parse(gen[0]!.text);
      expect(out.assets[0]).toMatchObject({ provider: "openai", synthetic: false, model: "e2e-model" });
      const usage = JSON.parse((await call("openforge_usage"))[0]!.text);
      expect(usage.todayUsd).toBeCloseTo(0.05);
      const everything = JSON.stringify([providers, out, usage]);
      expect(everything).not.toContain(KEY);
    } finally { await c.close(); }
  }, 30_000);
});
