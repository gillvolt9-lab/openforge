import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Project } from "@openforge/core";
import { buildWorkspace } from "@openforge/gateway";
import { tmpDir } from "./helpers.js";
import { AssetStore, GenerationEngine, encodePng } from "@openforge/generation-engine";
import { ApiImageProvider, ComfyUiProvider, EnvCredentialStore, PRESETS, ProviderConfigFile, imageFile, txt2img, buildProviders, saveProviderConfig, testAccount, testMessage, textModel, type ImageFlavor } from "@openforge/providers";
import { EXAMPLES, designAnimation, designScreen, draftSpec, extractJson, validateAnimation, validateScene, validateSpec } from "@openforge/ui-builder";

const png = encodePng(4, 4, new Uint8Array(64).fill(100)).toString("base64");
const KEY = "nvapi-test-SECRETSECRET1234";
const servers: http.Server[] = [];
afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

type Seen = { url: string; headers: http.IncomingHttpHeaders; body: any };
async function fake(reply: (s: Seen) => { status?: number; type?: string; body: unknown }): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      const s = { url: req.url!, headers: req.headers, body: b ? JSON.parse(b) : undefined };
      seen.push(s);
      const r = reply(s);
      res.writeHead(r.status ?? 200, { "content-type": r.type ?? "application/json" }).end(typeof r.body === "string" ? r.body : JSON.stringify(r.body));
    });
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}
const ctx = { signal: new AbortController().signal, onProgress: () => undefined };
const image = (flavor: ImageFlavor, base: string) => new ApiImageProvider({ id: flavor, label: flavor, flavor, baseUrl: base, model: "vendor/model", apiKey: KEY });

describe("image APIs (against local fakes of the documented shapes)", () => {
  const cases: Array<[ImageFlavor, unknown, string, (s: Seen) => void]> = [
    ["openrouter", { data: [{ b64_json: png }], usage: { cost: 0.04 } }, "/images", (s) => {
      expect(s.headers.authorization).toBe(`Bearer ${KEY}`);
      expect(s.body).toMatchObject({ model: "vendor/model", aspect_ratio: "16:9" });
    }],
    ["gemini", { candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: png } }] } }] }, "/models/vendor%2Fmodel:generateContent", (s) => {
      expect(s.headers["x-goog-api-key"]).toBe(KEY);
      expect(s.headers.authorization).toBeUndefined();
      expect(s.body.generationConfig.imageConfig.aspectRatio).toBe("16:9");
    }],
    ["nvidia", { artifacts: [{ base64: png }] }, "/vendor/model", (s) => expect(s.body).toMatchObject({ width: 1344, height: 768 })],
  ];
  it.each(cases)("%s: sends one request per image and reads the reply", async (flavor, body, url, check) => {
    const f = await fake(() => ({ body }));
    const out = await image(flavor, f.base).generateImage({ prompt: "coin", aspectRatio: "16:9", size: 1024, count: 2 } as never, ctx);
    expect(out.files.map((x) => x.format)).toEqual(["png", "png"]);
    expect(f.seen).toHaveLength(2);
    expect(f.seen[0]!.url).toBe(url);
    check(f.seen[0]!);
  });
  it("fails loudly when a model returns no image, without leaking the key", async () => {
    const f = await fake(() => ({ body: { candidates: [{ content: { parts: [{ text: "no" }] } }] } }));
    await expect(image("gemini", f.base).generateImage({ prompt: "x", aspectRatio: "1:1", size: 512, count: 1 } as never, ctx)).rejects.toThrow(/no image/);
    const denied = await fake(() => ({ status: 401, body: `bad key ${KEY}` }));
    await expect(image("openrouter", denied.base).generateImage({ prompt: "x", aspectRatio: "1:1", size: 512, count: 1 } as never, ctx)).rejects.not.toThrow(KEY);
  });
});

describe("text models", () => {
  it("OpenAI-compatible: calls chat/completions and returns the text", async () => {
    const f = await fake(() => ({ body: { choices: [{ finish_reason: "stop", message: { content: "hello" } }] } }));
    const m = textModel({ id: "x", preset: "nvidia", baseUrl: `${f.base}/v1`, model: "meta/llama", apiKey: KEY });
    expect(await m.complete("sys", "user")).toBe("hello");
    expect(f.seen[0]!.url).toBe("/v1/chat/completions");
    expect(f.seen[0]!.body).toMatchObject({ model: "meta/llama", max_tokens: 8000, messages: [{ role: "system", content: "sys" }, { role: "user", content: "user" }] });
  });
  it("Anthropic: uses the Messages API through the official SDK", async () => {
    const events = [
      ["message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "bonjour" } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } }],
      ["message_stop", { type: "message_stop" }],
    ].map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
    const f = await fake(() => ({ type: "text/event-stream", body: events }));
    const m = textModel({ id: "a", preset: "anthropic", baseUrl: f.base, model: "claude-opus-5-5", apiKey: KEY });
    expect(await m.complete("sys", "user")).toBe("bonjour");
    expect(f.seen[0]!.url).toBe("/v1/messages");
    expect(f.seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`); // how the SDK sends an explicit API key
    expect(f.seen[0]!.body).toMatchObject({ model: "claude-opus-5-5", system: "sys", stream: true });
    expect(f.seen[0]!.body).not.toHaveProperty("temperature");
  });
  it("never falls back to this machine's own Anthropic credentials", () => {
    expect(() => textModel({ id: "a", preset: "anthropic", baseUrl: PRESETS.anthropic.baseUrl, model: "claude-opus-5-5" })).toThrow(/API key/);
  });
  it("only claims a key was accepted where the check really needs the key", async () => {
    expect(testMessage("OpenRouter", PRESETS.openrouter.baseUrl, true)).toMatch(/accepted the key/);
    expect(testMessage("NVIDIA", PRESETS.nvidia.baseUrl, true)).toMatch(/only checked when you generate/);
    const f = await fake(() => ({ status: 401, body: `no ${KEY}` }));
    const r = await testAccount({ id: "o", preset: "openrouter", baseUrl: f.base, apiKey: KEY });
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain(KEY);
    expect(f.seen[0]!.url).toBe("/key");
  });
});

describe("connections", () => {
  it("builds text and image providers per connection and skips those without a key", async () => {
    const cfg = ProviderConfigFile.parse({ connections: [
      { id: "claude", preset: "anthropic" },
      { id: "router", preset: "openrouter", textModel: "a/b", imageModel: "c/d" },
      { id: "local", preset: "ollama", textModel: "qwen" },
      { id: "nokey", preset: "nvidia", textModel: "m" },
    ], defaultImage: "router" });
    const built = await buildProviders(cfg, new EnvCredentialStore({ OPENFORGE_KEY_CLAUDE: "sk-ant-abcdefgh12", OPENFORGE_KEY_ROUTER: "sk-or-abcdefgh12" }));
    expect(built.text.map((t) => [t.id, t.model])).toEqual([["claude", "claude-opus-5-5"], ["router", "a/b"], ["local", "qwen"]]);
    expect(built.providers.map((p) => p.capabilities().id)).toEqual(["router"]);
    expect(built.warnings).toEqual([expect.stringMatching(/^nokey: .*no API key/)]);
    expect(() => ProviderConfigFile.parse({ connections: [{ id: "a", preset: "ollama" }, { id: "a", preset: "ollama" }] })).toThrow(/unique/);
  });
});

describe("ComfyUI built-in workflow", () => {
  it("picks an installed checkpoint when no workflow file is given", async () => {
    const f = await fake((s) => {
      if (s.url === "/object_info/CheckpointLoaderSimple") return { body: { CheckpointLoaderSimple: { input: { required: { ckpt_name: [["sd15.safetensors"]] } } } } };
      if (s.url === "/prompt") return { body: { prompt_id: "p1" } };
      if (s.url === "/history/p1") return { body: { p1: { status: { completed: true }, outputs: { "9": { images: [{ filename: "a.png", type: "output", subfolder: "" }] } } } } };
      return { type: "image/png", body: Buffer.from(png, "base64").toString("latin1") };
    });
    const c = new ComfyUiProvider({ baseUrl: f.base, pollMs: 1 });
    await c.generateImage({ prompt: "sword", aspectRatio: "1:1", size: 512, count: 1 } as never, ctx).catch(() => undefined);
    const queued = f.seen.find((s) => s.url === "/prompt")!.body.prompt;
    expect(queued["4"].inputs.ckpt_name).toBe("sd15.safetensors");
    expect(queued["6"].inputs.text).toBe("sword");
    expect(queued["5"].inputs).toMatchObject({ width: 512, height: 512, batch_size: 1 });
  });
});

describe("default image provider", () => {
  it("is the one chosen in settings, not the last one listed", async () => {
    const f = await fake(() => ({ body: { data: [{ b64_json: png }] } }));
    const file = path.join(tmpDir(), "providers.json");
    saveProviderConfig({ connections: ["first", "second"].map((id) => ({ id, preset: "custom", baseUrl: f.base, imageModel: "m" })), defaultImage: "first" }, file);
    vi.stubEnv("OPENFORGE_PROVIDERS", file);
    const ws = await buildWorkspace(Project.open(tmpDir(), { init: true }));
    const job = ws.engine.submitImage({ prompt: "x", size: 64 });
    expect((await ws.engine.waitFor(job.id)).provider).toBe("first");
    vi.unstubAllEnvs();
  });
});

describe("image quality", () => {
  it("composes near the model's native size, then enlarges and re-details", () => {
    const big = txt2img("v1-5.safetensors", 1024, 576);
    expect([big.width, big.height]).toEqual([512, 288]);
    expect(big.graph["10"]).toMatchObject({ class_type: "LatentUpscaleBy", inputs: { scale_by: 2 } });
    expect(big.graph["8"]).toMatchObject({ inputs: { samples: ["11", 0] } });
    expect(txt2img("v1-5.safetensors", 512, 512).graph["10"]).toBeUndefined();
    expect(txt2img("sd_xl_base.safetensors", 1024, 1024).graph["10"]).toBeUndefined();
  });
  it("adds the preset's wording to what the provider receives, not to what is recorded", async () => {
    const seen: any[] = [];
    const engine = new GenerationEngine(new AssetStore(Project.open(tmpDir(), { init: true })));
    engine.register({ capabilities: () => ({ id: "spy", displayName: "spy", synthetic: true, assetCategories: ["image"], models: ["m"], supportsCancel: false, requiresCredentials: false }), testConnection: async () => ({ ok: true, message: "" }), generateImage: async (req) => { seen.push(req); return { files: [imageFile(Buffer.from(png, "base64"), "m", "spy")] }; } }, { default: true });
    const job = await engine.waitFor(engine.submitImage({ prompt: "a sword", preset: "icon" }).id);
    expect(seen[0].prompt).toMatch(/^a sword, game item icon/);
    expect(seen[0].negativePrompt).toContain("watermark");
    expect(job.request.prompt).toBe("a sword");
  });
});

describe("ComfyUI auto-start", () => {
  it("leaves a running server alone, and says what is missing otherwise", async () => {
    const f = await fake(() => ({ body: {} }));
    await new ComfyUiProvider({ baseUrl: f.base, installDir: "/nonexistent" }).ensureRunning();
    await expect(new ComfyUiProvider({ baseUrl: "http://127.0.0.1:9", installDir: "/nonexistent" }).ensureRunning()).rejects.toThrow(/No ComfyUI install/);
  });
});

describe("drafting specs from a description", () => {
  const good = { schemaVersion: 1, root: { class: "ScreenGui", name: "Shop", props: {}, children: [] } };
  it("turns a content brief into a designed screen", async () => {
    const out = await draftSpec("ui", "a pet shop", async () => JSON.stringify({ screen: "shop", title: "Pet Shop", theme: "no-such-theme", items: [{ name: "Dog", price: 50, icon: "🐶", rarity: "mythic" }] }));
    const json = JSON.stringify(out.spec);
    expect(out.attempts).toBe(1);
    expect(json).toContain("Pet Shop");
    expect(json).toContain("Buy_Dog");
  });
  it("shows the model examples that pass the real validators", () => {
    expect(() => { validateSpec(designScreen(EXAMPLES.ui)); validateSpec(EXAMPLES["ui-freeform"]); validateScene(EXAMPLES.scene); validateAnimation(designAnimation(EXAMPLES.animation)); }).not.toThrow();
  });
  it("reads JSON wrapped in reasoning and code fences", () => {
    expect(extractJson('<think>{no}</think>Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("sends validator errors back until the spec is valid", async () => {
    const prompts: string[] = [];
    const replies = ['{"schemaVersion":1,"root":{"class":"Nope","name":"x"}}', JSON.stringify(good)];
    const out = await draftSpec("ui-freeform", "a shop", async (_s, user) => { prompts.push(user); return replies.shift()!; });
    expect(out).toEqual({ spec: good, attempts: 2 });
    expect(prompts[1]).toContain("rejected");
  });
  it("gives up after three invalid replies", async () => {
    await expect(draftSpec("scene", "x", async () => "not json")).rejects.toThrow(/after 3 tries/);
  });
});
