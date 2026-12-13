/**
 * OpenAI Images adapter. Follows the public reference (read 2026-12-08):
 *   POST https://api.openai.com/v1/images/generations   { model, prompt, n, size, ... }
 *   GPT image models return base64 in data[].b64_json.
 * Sizes used: 1024x1024, 1536x1024, 1024x1536 (the documented set for GPT Image models).
 * NOT verified against the live API in this repository (no key was available): treat as untested.
 * The model name is required configuration: OpenAI retires models (gpt-image-1 was shut down
 * 2026-10-23 per its docs), so none is hard-coded.
 */
import type { ImageGenerationRequest, ProviderCapabilities } from "@openforge/shared-types";
import { ProviderError, readPngSize, type GeneratedFile, type ImageProvider, type ProviderContext } from "@openforge/generation-engine";
import { request, scrub } from "./http.js";

export interface OpenAiConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  /** User-supplied price per generated image, used only for spend limits and estimates. */
  pricePerImageUsd?: number;
}

const SIZE: Record<string, string> = { "1:1": "1024x1024", "16:9": "1536x1024", "4:3": "1536x1024", "9:16": "1024x1536", "3:4": "1024x1536" };

export class OpenAiImageProvider implements ImageProvider {
  private readonly base: string;
  constructor(private readonly cfg: OpenAiConfig) {
    if (!cfg.apiKey) throw new Error("OpenAI provider needs an API key.");
    if (!cfg.model) throw new Error("OpenAI provider needs a model name (see OpenAI's current image model list).");
    this.base = (cfg.baseUrl ?? "https://api.openai.com").replace(/\/$/, "");
    if (!/^https:\/\//.test(this.base) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(this.base)) throw new Error("baseUrl must be https (or http on localhost for testing).");
  }

  capabilities(): ProviderCapabilities {
    return { id: "openai", displayName: `OpenAI Images (${this.cfg.model})`, synthetic: false, assetCategories: ["image"], models: [this.cfg.model], supportsCancel: true, requiresCredentials: true };
  }

  estimateCostUsd(req: ImageGenerationRequest): number | undefined {
    return this.cfg.pricePerImageUsd === undefined ? undefined : this.cfg.pricePerImageUsd * req.count;
  }

  async testConnection() {
    try {
      const r = await request(`${this.base}/v1/models/${encodeURIComponent(this.cfg.model)}`, { headers: { authorization: `Bearer ${this.cfg.apiKey}` }, timeoutMs: 15_000, secrets: [this.cfg.apiKey] });
      await r.arrayBuffer();
      return { ok: true, message: `Authenticated; model "${this.cfg.model}" is visible to this key.` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  async generateImage(req: ImageGenerationRequest, ctx: ProviderContext) {
    const prompt = req.negativePrompt ? `${req.prompt}\n\nAvoid: ${req.negativePrompt}` : req.prompt; // the API has no negative-prompt field
    const res = await request(`${this.base}/v1/images/generations`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.cfg.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: this.cfg.model, prompt, n: req.count, size: SIZE[req.aspectRatio] ?? "auto" }),
      secrets: [this.cfg.apiKey],
    }, ctx.signal);
    ctx.onProgress(0.8);
    let json: { data?: Array<{ b64_json?: string }> };
    try { json = (await res.json()) as typeof json; } catch { throw new ProviderError("OpenAI returned a non-JSON response.", false); }
    const items = json.data ?? [];
    if (items.length === 0) throw new ProviderError("OpenAI returned no images.", false);
    const files: GeneratedFile[] = items.map((it) => {
      if (!it.b64_json) throw new ProviderError("OpenAI response item had no b64_json.", false);
      const data = Buffer.from(it.b64_json, "base64");
      const size = readPngSize(data);
      return { data, format: size ? "png" : "bin", width: size?.width, height: size?.height, model: this.cfg.model, category: "image", license: { name: "provider-terms", notes: "Output rights are governed by the OpenAI terms for your account; review before shipping." } };
    });
    ctx.onProgress(1);
    return { files, usage: { estimatedCostUsd: this.estimateCostUsd(req), units: files.length } };
  }
}

export { scrub };
