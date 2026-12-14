import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { Project } from "@openforge/core";
import { AssetStore, GenerationEngine, MockModel3DProvider } from "@openforge/generation-engine";
import { ElevenLabsProvider, EnvCredentialStore, MeshyProvider, ProviderConfigFile, buildProviders, uploadToRoblox } from "@openforge/providers";
import { tmpDir } from "./helpers.js";

const KEY = "test-SECRETSECRET1234";
const servers: http.Server[] = [];
afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; raw: Buffer };
async function fake(reply: (s: Seen, base: string) => { status?: number; body: unknown }): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  let base = "";
  const server = http.createServer((req, res) => {
    const parts: Buffer[] = []; req.on("data", (c) => parts.push(c)); req.on("end", () => {
      const s = { method: req.method!, url: req.url!, headers: req.headers, raw: Buffer.concat(parts) };
      seen.push(s);
      const r = reply(s, base);
      res.writeHead(r.status ?? 200).end(Buffer.isBuffer(r.body) ? r.body : typeof r.body === "string" ? r.body : JSON.stringify(r.body));
    });
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, seen };
}
const engine = () => new GenerationEngine(new AssetStore(Project.open(tmpDir(), { init: true })), { retryBaseDelayMs: 1 });

async function glbBytes(): Promise<Buffer> {
  const out = await new MockModel3DProvider().generateModel({ prompt: "box", targetTriangles: 12, count: 1, useVisualProfile: false }, { signal: new AbortController().signal, onProgress: () => undefined });
  return Buffer.from(out.files[0]!.data);
}

describe("Meshy (against a local fake of the documented flow)", () => {
  it("creates a task, polls it, downloads the GLB without sending the key", async () => {
    const glb = await glbBytes();
    let polls = 0;
    const f = await fake((s, base) => {
      if (s.method === "POST") return { status: 202, body: { id: "t1", status: "PENDING" } };
      if (s.url === "/openapi/v2/tasks/t1") return { body: ++polls < 2 ? { status: "IN_PROGRESS", progress: 40 } : { status: "SUCCEEDED", output: { model_urls: { glb: `${base}/file.glb` } } } };
      return { body: glb };
    });
    const e = engine(); e.register(new MeshyProvider({ id: "meshy", baseUrl: f.base, apiKey: KEY, pollMs: 1 }), { default: true });
    const done = await e.waitFor(e.submitModel({ prompt: "a chest", targetTriangles: 100_000 }).id);
    expect(done.error).toBeUndefined();
    expect(done.assets[0]).toMatchObject({ format: "glb", synthetic: false, provider: "meshy" });
    expect(f.seen[0]!.url).toBe("/openapi/v2/text-to-3d");
    expect(JSON.parse(f.seen[0]!.raw.toString())).toMatchObject({ prompt: "a chest", texture_model: "meshy-7", target_polycount: 20_000 });
    expect(f.seen.find((s) => s.url === "/file.glb")!.headers.authorization).toBeUndefined();
  });
  it("reports a failed task", async () => {
    const f = await fake((s) => (s.method === "POST" ? { body: { id: "t1" } } : { body: { status: "FAILED", task_error: { message: "nope" } } }));
    const e = engine(); e.register(new MeshyProvider({ id: "meshy", baseUrl: f.base, apiKey: KEY, pollMs: 1 }), { default: true });
    expect((await e.waitFor(e.submitModel({ prompt: "x" }).id)).error).toMatch(/nope/);
  });
});

describe("ElevenLabs (against a local fake)", () => {
  it("sends the documented bodies and stores MP3 audio", async () => {
    const f = await fake(() => ({ body: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(64)]) }));
    const e = engine(); e.register(new ElevenLabsProvider({ id: "eleven", baseUrl: f.base, apiKey: KEY }), { default: true });
    const sfx = await e.waitFor(e.submitAudio({ prompt: "coin pickup", seconds: 60 }).id);
    await e.waitFor(e.submitAudio({ prompt: "calm forest", kind: "music", seconds: 20 }).id);
    expect(sfx.assets[0]).toMatchObject({ format: "mp3", category: "audio" });
    expect(f.seen.map((s) => [s.url, JSON.parse(s.raw.toString())])).toEqual([["/v1/sound-generation", { text: "coin pickup", duration_seconds: 30 }], ["/v1/music", { prompt: "calm forest", music_length_ms: 20_000 }]]);
    expect(f.seen[0]!.headers["xi-api-key"]).toBe(KEY);
  });
  it("rejects a reply that is not audio", async () => {
    const f = await fake(() => ({ body: "<html>" }));
    const e = engine(); e.register(new ElevenLabsProvider({ id: "eleven", baseUrl: f.base, apiKey: KEY }), { default: true });
    expect((await e.waitFor(e.submitAudio({ prompt: "x" }).id)).status).toBe("failed");
  });
  it("is built from a saved connection, as is Meshy", async () => {
    const cfg = ProviderConfigFile.parse({ connections: [{ id: "meshy", preset: "meshy" }, { id: "elevenlabs", preset: "elevenlabs" }], roblox: { userId: "123" } });
    const built = await buildProviders(cfg, new EnvCredentialStore({ OPENFORGE_KEY_MESHY: KEY, OPENFORGE_KEY_ELEVENLABS: KEY }));
    expect(built.providers.map((p) => p.capabilities().assetCategories[0])).toEqual(["model3d", "audio"]);
    expect(built.text).toEqual([]);
  });
});

describe("Roblox upload (against a local fake of Open Cloud)", () => {
  const upload = (base: string, extra = {}) => uploadToRoblox({ apiKey: KEY, creator: { userId: "123" }, name: "Coin", description: "d", data: Buffer.from("png-bytes"), format: "png", baseUrl: base, pollMs: 1, ...extra });
  it("posts the multipart request and waits for the operation", async () => {
    const f = await fake((s) => (s.method === "POST" ? { body: { path: "operations/op1" } } : { body: { done: true, response: { assetId: "2205400862", moderationResult: { moderationState: "Reviewing" } } } }));
    expect(await upload(f.base)).toEqual({ assetId: "2205400862", moderation: "Reviewing" });
    const body = f.seen[0]!.raw.toString();
    expect(f.seen[0]!.url).toBe("/assets/v1/assets");
    expect(f.seen[0]!.headers["x-api-key"]).toBe(KEY);
    expect(body).toContain('{"assetType":"Image","displayName":"Coin","description":"d","creationContext":{"creator":{"userId":"123"}}}');
    expect(body).toContain("Content-Type: image/png");
    expect(f.seen[1]!.url).toBe("/assets/v1/operations/op1");
  });
  it("refuses bad input before sending anything, and never leaks the key", async () => {
    const f = await fake(() => ({ status: 401, body: `bad ${KEY}` }));
    await expect(upload(f.base, { format: "obj" })).rejects.toThrow(/does not accept/);
    await expect(upload(f.base, { creator: {} })).rejects.toThrow(/user or group id/);
    expect(f.seen).toHaveLength(0);
    await expect(upload(f.base)).rejects.not.toThrow(KEY);
  });
});
