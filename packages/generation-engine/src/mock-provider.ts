import crypto from "node:crypto";
import type { ImageGenerationRequest, Model3DRequest, ProviderCapabilities } from "@openforge/shared-types";
import { boxMesh, writeGlb } from "@openforge/model-tools";
import { encodePng } from "./png.js";
import { ProviderError, type GeneratedFile, type ImageProvider, type Model3DProvider, type ProviderContext } from "./provider.js";

const ASPECT: Record<string, [number, number]> = { "1:1": [1, 1], "16:9": [16, 9], "9:16": [9, 16], "4:3": [4, 3], "3:4": [3, 4] };

export interface MockOptions {
  /** Delay per progress step, to exercise async job tracking. */
  stepDelayMs?: number;
  /** Fail the first N calls with a retryable error (for retry tests). */
  failFirst?: number;
}

/**
 * MOCK PROVIDER. Produces deterministic abstract gradients derived from a hash
 * of the prompt. It does NOT run any AI model: every asset it makes is marked
 * `synthetic: true` and must never be presented as real AI output.
 */
export class MockImageProvider implements ImageProvider {
  private calls = 0;
  constructor(private readonly opts: MockOptions = {}) {}

  capabilities(): ProviderCapabilities {
    return {
      id: "mock",
      displayName: "Mock provider (synthetic placeholders, no AI)",
      synthetic: true,
      assetCategories: ["image"],
      models: ["mock-gradient-v1"],
      supportsCancel: true,
      requiresCredentials: false,
    };
  }

  estimateCostUsd() { return 0; }

  async testConnection() {
    return { ok: true, message: "Mock provider is always available. It does not call any AI service." };
  }

  async generateImage(req: ImageGenerationRequest, ctx: ProviderContext) {
    if (this.calls++ < (this.opts.failFirst ?? 0)) throw new ProviderError("Simulated transient failure", true);
    const [aw, ah] = ASPECT[req.aspectRatio] ?? [1, 1];
    const scale = req.size / Math.max(aw, ah);
    const width = Math.max(16, Math.round(aw * scale));
    const height = Math.max(16, Math.round(ah * scale));
    const files: GeneratedFile[] = [];
    for (let i = 0; i < req.count; i++) {
      if (ctx.signal.aborted) throw new ProviderError("Cancelled");
      if (this.opts.stepDelayMs) await new Promise((r) => setTimeout(r, this.opts.stepDelayMs));
      const h = crypto.createHash("sha256").update(`${req.prompt}|${req.seed ?? 0}|${i}`).digest();
      const c1 = [h[0]!, h[1]!, h[2]!];
      const c2 = [h[3]!, h[4]!, h[5]!];
      const rgba = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const t = (x / width + y / height) / 2;
          const o = (y * width + x) * 4;
          for (let k = 0; k < 3; k++) rgba[o + k] = Math.round(c1[k]! * (1 - t) + c2[k]! * t);
          rgba[o + 3] = 255;
        }
      }
      files.push({
        data: encodePng(width, height, rgba),
        format: "png", width, height,
        model: "mock-gradient-v1",
        category: "image",
        license: { name: "CC0-1.0", notes: "Synthetic placeholder generated locally; contains no third-party content." },
      });
      ctx.onProgress((i + 1) / req.count);
    }
    return { files, usage: { estimatedCostUsd: 0, units: req.count } };
  }
}

/**
 * MOCK 3D PROVIDER. Emits a valid GLB box whose size and colour derive from a hash of the
 * prompt. It does NOT generate the described object; assets are marked `synthetic: true`.
 */
export class MockModel3DProvider implements Model3DProvider {
  capabilities(): ProviderCapabilities {
    return {
      id: "mock-3d", displayName: "Mock 3D provider (placeholder boxes, no AI)", synthetic: true,
      assetCategories: ["model3d"], models: ["mock-box-v1"], supportsCancel: true, requiresCredentials: false,
    };
  }
  async testConnection() { return { ok: true, message: "Mock 3D provider is always available. It does not call any AI service." }; }
  async generateModel(req: Model3DRequest, ctx: ProviderContext) {
    const files: GeneratedFile[] = [];
    for (let i = 0; i < req.count; i++) {
      if (ctx.signal.aborted) throw new ProviderError("Cancelled");
      const h = crypto.createHash("sha256").update(`${req.prompt}|${req.seed ?? 0}|${i}`).digest();
      const dim = (b: number) => 0.5 + (b / 255) * 2.5; // 0.5 .. 3 m
      const glb = writeGlb(boxMesh(dim(h[0]!), dim(h[1]!), dim(h[2]!)), { name: "MockMaterial", baseColor: [h[3]! / 255, h[4]! / 255, h[5]! / 255, 1], metallic: 0, roughness: 0.8 }, "MockBox");
      files.push({ data: glb, format: "glb", model: "mock-box-v1", category: "model3d", license: { name: "CC0-1.0", notes: "Synthetic placeholder generated locally." } });
      ctx.onProgress((i + 1) / req.count);
    }
    return { files, usage: { estimatedCostUsd: 0, units: req.count } };
  }
}
