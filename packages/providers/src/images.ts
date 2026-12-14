/**
 * Hosted image APIs. Request shapes, checked 2026-12-14:
 *  - openai:     POST {base}/images/generations {model,prompt,n,size} -> data[].b64_json (OpenAI reference)
 *  - openrouter: POST {base}/images {model,prompt,aspect_ratio} -> data[].b64_json (openrouter.ai/openapi.yaml)
 *  - gemini:     POST {base}/models/{model}:generateContent, x-goog-api-key -> candidates[].content.parts[].inlineData
 *                (ai.google.dev image generation guide)
 *  - nvidia:     POST {base}/{model} {prompt,width,height,seed,steps} -> artifacts[].base64. NVIDIA's reference page
 *                refused automated access; this follows several independent working clients, so treat it as unverified.
 * None has been called with a real key in this repository; tests use local fakes.
 */
import type { ImageGenerationRequest, ProviderCapabilities } from "@openforge/shared-types";
import { ProviderError, readPngSize, type GeneratedFile, type ImageProvider, type ProviderContext } from "@openforge/generation-engine";
import { request } from "./http.js";
import { checkBaseUrl, testMessage, type ImageFlavor } from "./presets.js";

export interface ApiImageConfig {
  id: string;
  label: string;
  flavor: ImageFlavor;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** User-supplied price per generated image, used only for spend limits and estimates. */
  pricePerImageUsd?: number;
}

const SIZE: Record<string, string> = { "1:1": "1024x1024", "16:9": "1536x1024", "4:3": "1536x1024", "9:16": "1024x1536", "3:4": "1024x1536" };
const NV_SIZE: Record<string, [number, number]> = { "1:1": [1024, 1024], "16:9": [1344, 768], "4:3": [1152, 896], "9:16": [768, 1344], "3:4": [896, 1152] };

/** Identify an image by its first bytes; anything else is rejected by the asset store. */
export function imageFile(data: Buffer, model: string, label: string): GeneratedFile {
  const png = readPngSize(data);
  const format = png ? "png" : data[0] === 0xff && data[1] === 0xd8 ? "jpg" : data.subarray(8, 12).toString("ascii") === "WEBP" ? "webp" : "bin";
  return { data, format, width: png?.width, height: png?.height, model, category: "image", license: { name: "provider-terms", notes: `Output rights are governed by ${label}'s terms for your account; review before shipping.` } };
}

export class ApiImageProvider implements ImageProvider {
  private readonly base: string;
  constructor(private readonly cfg: ApiImageConfig) {
    if (!cfg.model) throw new Error(`${cfg.label} needs an image model name.`);
    this.base = checkBaseUrl(cfg.baseUrl);
  }

  capabilities(): ProviderCapabilities {
    return { id: this.cfg.id, displayName: `${this.cfg.label} (${this.cfg.model})`, synthetic: false, assetCategories: ["image"], models: [this.cfg.model], supportsCancel: true, requiresCredentials: !!this.cfg.apiKey };
  }

  estimateCostUsd(req: ImageGenerationRequest): number | undefined {
    return this.cfg.pricePerImageUsd === undefined ? undefined : this.cfg.pricePerImageUsd * req.count;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
    if (this.cfg.apiKey) h[this.cfg.flavor === "gemini" ? "x-goog-api-key" : "authorization"] = this.cfg.flavor === "gemini" ? this.cfg.apiKey : `Bearer ${this.cfg.apiKey}`;
    return h;
  }
  private get secrets() { return this.cfg.apiKey ? [this.cfg.apiKey] : []; }

  async testConnection() {
    try {
      // NVIDIA's image host has no listing route, so there is nothing to check short of generating.
      if (this.cfg.flavor === "nvidia") return { ok: !!this.cfg.apiKey, message: this.cfg.apiKey ? "A key is stored. NVIDIA image keys are only checked when you generate." : "No API key stored." };
      // OpenRouter's model list is public; /key is the route that needs the key.
      const r = await request(`${this.base}/${this.cfg.flavor === "openrouter" ? "key" : "models"}`, { headers: this.headers(), timeoutMs: 15_000, secrets: this.secrets });
      await r.arrayBuffer();
      return { ok: true, message: testMessage(this.cfg.label, this.base, !!this.cfg.apiKey) };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  private async post(url: string, body: unknown, ctx: ProviderContext): Promise<any> {
    const res = await request(url, { method: "POST", headers: this.headers(), body: JSON.stringify(body), secrets: this.secrets }, ctx.signal);
    try { return await res.json(); } catch { throw new ProviderError(`${this.cfg.label} returned a non-JSON response.`, false); }
  }

  /** One API round trip; returns the base64 images in the reply. */
  private async call(prompt: string, req: ImageGenerationRequest, index: number, ctx: ProviderContext): Promise<{ images: string[]; costUsd?: number }> {
    const { flavor, model } = this.cfg;
    const refs = (ctx.references ?? []).map((r) => ({ mime: r.mime, base64: Buffer.from(r.data).toString("base64") }));
    const styled = refs.length ? `${prompt}\n\nMatch the art style, palette and finish of the reference image(s); do not copy their content.` : prompt;
    // Icons and pixel items need real transparency, which OpenAI's image models can produce.
    const transparent = req.preset === "icon" || req.preset === "pixel" ? { background: "transparent", output_format: "png" } : {};
    if (flavor === "openai") {
      const j = await this.post(`${this.base}/images/generations`, { model, prompt, n: req.count, size: SIZE[req.aspectRatio] ?? "auto", ...transparent }, ctx);
      return { images: (j.data ?? []).map((d: any) => d.b64_json) };
    }
    if (flavor === "openrouter") {
      const j = await this.post(`${this.base}/images`, { model, prompt: styled, aspect_ratio: req.aspectRatio, ...(refs.length ? { input_references: refs.map((r) => ({ type: "image_url", image_url: { url: `data:${r.mime};base64,${r.base64}` } })) } : {}) }, ctx);
      return { images: (j.data ?? []).map((d: any) => d.b64_json), costUsd: j.usage?.cost };
    }
    if (flavor === "gemini") {
      const j = await this.post(`${this.base}/models/${encodeURIComponent(model)}:generateContent`, {
        contents: [{ parts: [{ text: styled }, ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.base64 } }))] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: req.aspectRatio } },
      }, ctx);
      return { images: (j.candidates?.[0]?.content?.parts ?? []).filter((p: any) => p.inlineData ?? p.inline_data).map((p: any) => (p.inlineData ?? p.inline_data).data) };
    }
    const [width, height] = NV_SIZE[req.aspectRatio] ?? [1024, 1024];
    const j = await this.post(`${this.base}/${model}`, { prompt, width, height, seed: (req.seed ?? 0) + index, steps: 4 }, ctx);
    return { images: (j.artifacts ?? []).map((a: any) => a.base64) };
  }

  async generateImage(req: ImageGenerationRequest, ctx: ProviderContext) {
    // None of these APIs takes a negative prompt, so it goes into the text.
    const prompt = req.negativePrompt ? `${req.prompt}\n\nAvoid: ${req.negativePrompt}` : req.prompt;
    const images: string[] = [];
    let cost: number | undefined;
    for (let i = 0; i < req.count && images.length < req.count; i++) {
      const out = await this.call(prompt, req, i, ctx);
      if (out.images.length === 0) throw new ProviderError(`${this.cfg.label} returned no image. Check that "${this.cfg.model}" can generate images.`, false);
      images.push(...out.images);
      if (out.costUsd !== undefined) cost = (cost ?? 0) + out.costUsd;
      ctx.onProgress(Math.min(0.95, images.length / req.count));
    }
    const files = images.slice(0, req.count).map((b64) => {
      if (!b64) throw new ProviderError(`${this.cfg.label} response had no image data.`, false);
      return imageFile(Buffer.from(b64, "base64"), this.cfg.model, this.cfg.label);
    });
    ctx.onProgress(1);
    return { files, usage: { estimatedCostUsd: cost ?? this.estimateCostUsd(req), units: files.length } };
  }
}

/** The OpenAI preset with its defaults filled in. */
export class OpenAiImageProvider extends ApiImageProvider {
  constructor(cfg: { apiKey: string; model: string; baseUrl?: string; pricePerImageUsd?: number }) {
    if (!cfg.apiKey) throw new Error("OpenAI provider needs an API key.");
    const base = cfg.baseUrl ?? "https://api.openai.com";
    checkBaseUrl(base);
    super({ id: "openai", label: "OpenAI", flavor: "openai", ...cfg, baseUrl: new URL(base).pathname === "/" ? `${base.replace(/\/+$/, "")}/v1` : base });
  }
}
