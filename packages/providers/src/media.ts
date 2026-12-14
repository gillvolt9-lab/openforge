/**
 * 3D and audio APIs. Request shapes from the vendors' docs, read 2026-12-14:
 *  - Meshy: POST /openapi/v2/text-to-3d (one call: texture_model, no "mode"), then GET /openapi/v2/tasks/{id}
 *    -> output.model_urls.glb (docs.meshy.ai/en/api/text-to-3d, docs.meshy.ai/api/v2/tasks)
 *  - ElevenLabs: POST /v1/sound-generation {text, duration_seconds?}, POST /v1/music {prompt, music_length_ms?},
 *    header xi-api-key, audio bytes back (elevenlabs.io/docs/api-reference)
 * Neither has been called with a real key in this repository; tests use local fakes.
 */
import type { AudioRequest, Model3DRequest, ProviderCapabilities } from "@openforge/shared-types";
import { ProviderError, type AudioProvider, type GeneratedFile, type Model3DProvider, type ProviderContext } from "@openforge/generation-engine";
import { request } from "./http.js";
import { checkBaseUrl, testMessage } from "./presets.js";

export interface MediaConfig { id: string; baseUrl: string; apiKey: string; pollMs?: number }

const ROBLOX_MESH_TRIANGLES = 20_000;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
});

export class MeshyProvider implements Model3DProvider {
  private readonly base: string;
  constructor(private readonly cfg: MediaConfig) { this.base = checkBaseUrl(cfg.baseUrl); }

  capabilities(): ProviderCapabilities {
    return { id: this.cfg.id, displayName: "Meshy (text to 3D)", synthetic: false, assetCategories: ["model3d"], models: ["meshy"], supportsCancel: true, requiresCredentials: true };
  }
  private get auth() { return { authorization: `Bearer ${this.cfg.apiKey}` }; }

  async testConnection() {
    try {
      await (await request(`${this.base}/openapi/v2/tasks?page_size=1`, { headers: this.auth, timeoutMs: 15_000, secrets: [this.cfg.apiKey] })).arrayBuffer();
      return { ok: true, message: testMessage("Meshy", this.base, true) };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  private async one(req: Model3DRequest, ctx: ProviderContext): Promise<GeneratedFile> {
    const opts = { headers: this.auth, secrets: [this.cfg.apiKey] };
    const created = await (await request(`${this.base}/openapi/v2/text-to-3d`, {
      ...opts, method: "POST", headers: { ...this.auth, "content-type": "application/json" },
      body: JSON.stringify({
        prompt: req.prompt.slice(0, 800), should_texture: true, texture_model: "meshy-7", target_formats: ["glb"],
        should_remesh: true, target_polycount: Math.min(req.targetTriangles, ROBLOX_MESH_TRIANGLES),
      }),
    }, ctx.signal)).json() as { id?: string };
    if (!created.id) throw new ProviderError("Meshy did not return a task id.", false);

    const deadline = Date.now() + 15 * 60_000;
    for (;;) {
      await sleep(this.cfg.pollMs ?? 5000, ctx.signal);
      ctx.signal.throwIfAborted();
      const task = await (await request(`${this.base}/openapi/v2/tasks/${encodeURIComponent(created.id)}`, opts, ctx.signal)).json() as {
        status?: string; progress?: number; output?: { model_urls?: { glb?: string } }; task_error?: { message?: string };
      };
      if (task.status === "SUCCEEDED") {
        const url = task.output?.model_urls?.glb;
        if (!url) throw new ProviderError("Meshy finished without a GLB file.", false);
        const file = await request(checkBaseUrl(url), { timeoutMs: 120_000 }, ctx.signal); // signed URL: no key sent
        return { data: Buffer.from(await file.arrayBuffer()), format: "glb", model: "meshy", category: "model3d", license: { name: "provider-terms", notes: "Output rights are governed by Meshy's terms for your plan; review before shipping." } };
      }
      if (task.status === "FAILED") throw new ProviderError(`Meshy could not make this model: ${task.task_error?.message ?? "no detail"}`, false);
      if (Date.now() > deadline) throw new ProviderError("Meshy did not finish in 15 minutes.", false);
      ctx.onProgress(Math.min(0.95, (task.progress ?? 0) / 100));
    }
  }

  async generateModel(req: Model3DRequest, ctx: ProviderContext) {
    const files: GeneratedFile[] = [];
    for (let i = 0; i < req.count; i++) files.push(await this.one(req, ctx));
    return { files };
  }
}

export class ElevenLabsProvider implements AudioProvider {
  private readonly base: string;
  constructor(private readonly cfg: MediaConfig) { this.base = checkBaseUrl(cfg.baseUrl); }

  capabilities(): ProviderCapabilities {
    return { id: this.cfg.id, displayName: "ElevenLabs (sound and music)", synthetic: false, assetCategories: ["audio"], models: ["elevenlabs"], supportsCancel: true, requiresCredentials: true };
  }

  async testConnection() {
    try {
      await (await request(`${this.base}/v1/models`, { headers: { "xi-api-key": this.cfg.apiKey }, timeoutMs: 15_000, secrets: [this.cfg.apiKey] })).arrayBuffer();
      return { ok: true, message: testMessage("ElevenLabs", this.base, true) };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  async generateAudio(req: AudioRequest, ctx: ProviderContext) {
    const music = req.kind === "music";
    const body = music
      ? { prompt: req.prompt, ...(req.seconds ? { music_length_ms: Math.round(Math.max(3, req.seconds) * 1000) } : {}) }
      : { text: req.prompt, ...(req.seconds ? { duration_seconds: Math.min(30, req.seconds) } : {}) };
    const res = await request(`${this.base}/v1/${music ? "music" : "sound-generation"}`, {
      method: "POST", headers: { "xi-api-key": this.cfg.apiKey, "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 600_000, secrets: [this.cfg.apiKey],
    }, ctx.signal);
    const data = Buffer.from(await res.arrayBuffer());
    const mp3 = data.subarray(0, 3).toString("ascii") === "ID3" || (data[0] === 0xff && (data[1]! & 0xe0) === 0xe0);
    if (!mp3) throw new ProviderError("ElevenLabs did not return MP3 audio.", false);
    return { files: [{ data, format: "mp3", model: music ? "music" : "sound-effects", category: "audio" as const, license: { name: "provider-terms", notes: "Output rights depend on your ElevenLabs plan; review before shipping." } }] };
  }
}
