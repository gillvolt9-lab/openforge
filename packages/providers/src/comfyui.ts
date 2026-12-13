/**
 * ComfyUI adapter (local server). Uses the documented HTTP routes: POST /prompt,
 * GET /history/{prompt_id}, GET /view, POST /interrupt, GET /system_stats
 * (https://docs.comfy.org/development/comfyui-server/comms_routes).
 * Workflows are user-supplied (API format) because they reference the user's own checkpoints.
 * String values that are exactly "{{prompt}}", "{{negative}}", "{{seed}}", "{{width}}",
 * "{{height}}" or "{{batch}}" are replaced (numbers stay numbers).
 * NOT verified against a live ComfyUI in this repository (none installed): treat as untested.
 */
import crypto from "node:crypto";
import type { ImageGenerationRequest, ProviderCapabilities } from "@openforge/shared-types";
import { ProviderError, readPngSize, type GeneratedFile, type ImageProvider, type ProviderContext } from "@openforge/generation-engine";
import { request } from "./http.js";

export interface ComfyConfig {
  /** e.g. http://127.0.0.1:8188 — only loopback hosts are accepted. */
  baseUrl: string;
  /** API-format workflow with {{placeholders}}. */
  workflow: Record<string, unknown>;
  pollMs?: number;
  maxWaitMs?: number;
}

const ASPECT: Record<string, [number, number]> = { "1:1": [1, 1], "16:9": [16, 9], "9:16": [9, 16], "4:3": [4, 3], "3:4": [3, 4] };

export function fillWorkflow(wf: unknown, vars: Record<string, string | number>): unknown {
  if (typeof wf === "string") {
    const m = /^\{\{(\w+)\}\}$/.exec(wf);
    return m && m[1]! in vars ? vars[m[1]!] : wf;
  }
  if (Array.isArray(wf)) return wf.map((x) => fillWorkflow(x, vars));
  if (wf && typeof wf === "object") return Object.fromEntries(Object.entries(wf).map(([k, v]) => [k, fillWorkflow(v, vars)]));
  return wf;
}

export class ComfyUiProvider implements ImageProvider {
  private readonly base: string;
  constructor(private readonly cfg: ComfyConfig) {
    const u = new URL(cfg.baseUrl);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) throw new Error("ComfyUI baseUrl must be a loopback address (127.0.0.1/localhost).");
    this.base = u.origin;
    if (!JSON.stringify(cfg.workflow).includes("{{prompt}}")) throw new Error("Workflow template must contain a {{prompt}} placeholder.");
  }

  capabilities(): ProviderCapabilities {
    return { id: "comfyui", displayName: "ComfyUI (local)", synthetic: false, assetCategories: ["image"], models: ["workflow"], supportsCancel: true, requiresCredentials: false };
  }

  async testConnection() {
    try {
      const r = await request(`${this.base}/system_stats`, { timeoutMs: 5000 });
      const j = (await r.json()) as { system?: { comfyui_version?: string } };
      return { ok: true, message: `ComfyUI reachable${j.system?.comfyui_version ? ` (v${j.system.comfyui_version})` : ""}.` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  async generateImage(req: ImageGenerationRequest, ctx: ProviderContext) {
    const [aw, ah] = ASPECT[req.aspectRatio] ?? [1, 1];
    const scale = req.size / Math.max(aw, ah);
    const round8 = (n: number) => Math.max(64, Math.round(n / 8) * 8);
    const prompt = fillWorkflow(this.cfg.workflow, {
      prompt: req.prompt, negative: req.negativePrompt ?? "", seed: req.seed ?? Math.floor(Math.random() * 2 ** 31),
      width: round8(aw * scale), height: round8(ah * scale), batch: req.count,
    });
    const queued = await request(`${this.base}/prompt`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, client_id: crypto.randomUUID() }),
    }, ctx.signal);
    const { prompt_id: id } = (await queued.json()) as { prompt_id?: string };
    if (!id) throw new ProviderError("ComfyUI did not return a prompt_id.", false);

    const onAbort = () => { void fetch(`${this.base}/interrupt`, { method: "POST" }).catch(() => undefined); };
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const deadline = Date.now() + (this.cfg.maxWaitMs ?? 10 * 60_000);
      type Out = { images?: Array<{ filename: string; subfolder: string; type: string }> };
      let outputs: Record<string, Out> | undefined;
      while (!outputs) {
        if (ctx.signal.aborted) throw new ProviderError("Cancelled", false);
        if (Date.now() > deadline) throw new ProviderError("Timed out waiting for ComfyUI.", false);
        const h = await request(`${this.base}/history/${encodeURIComponent(id)}`, { timeoutMs: 15_000 }, ctx.signal);
        const entry = ((await h.json()) as Record<string, { outputs?: Record<string, Out>; status?: { status_str?: string; messages?: unknown[] } }>)[id];
        if (entry?.status?.status_str === "error") throw new ProviderError("ComfyUI reported an execution error.", false);
        if (entry?.outputs && Object.keys(entry.outputs).length) outputs = entry.outputs;
        else await new Promise((r) => setTimeout(r, this.cfg.pollMs ?? 500));
      }
      const files: GeneratedFile[] = [];
      for (const node of Object.values(outputs)) for (const img of node.images ?? []) {
        if (img.type === "temp") continue; // previews, not results
        const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder, type: img.type });
        const data = Buffer.from(await (await request(`${this.base}/view?${q}`, {}, ctx.signal)).arrayBuffer());
        const size = readPngSize(data);
        files.push({ data, format: size ? "png" : "bin", width: size?.width, height: size?.height, model: "comfyui-workflow", category: "image", license: { name: "model-dependent", notes: "Licence depends on the checkpoint/LoRAs in your workflow; review before shipping." } });
      }
      if (files.length === 0) throw new ProviderError("ComfyUI finished without saved output images.", false);
      ctx.onProgress(1);
      return { files, usage: { units: files.length } };
    } finally {
      ctx.signal.removeEventListener("abort", onAbort);
    }
  }
}
