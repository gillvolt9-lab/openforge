/**
 * ComfyUI adapter (local server). Uses the documented HTTP routes: POST /prompt,
 * GET /history/{prompt_id}, GET /view, POST /interrupt, GET /system_stats
 * (https://docs.comfy.org/development/comfyui-server/comms_routes).
 * Workflows are user-supplied (API format) because they reference the user's own checkpoints.
 * String values that are exactly "{{prompt}}", "{{negative}}", "{{seed}}", "{{width}}",
 * "{{height}}", "{{batch}}" or "{{checkpoint}}" are replaced (numbers stay numbers).
 */
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ImageGenerationRequest, ProviderCapabilities } from "@openforge/shared-types";
import { ProviderError, readPngSize, type GeneratedFile, type ImageProvider, type ProviderContext } from "@openforge/generation-engine";
import { request } from "./http.js";

export interface ComfyConfig {
  /** e.g. http://127.0.0.1:8188 — only loopback hosts are accepted. */
  baseUrl: string;
  /** API-format workflow with {{placeholders}}. Omit to use the built-in text-to-image graph. */
  workflow?: Record<string, unknown>;
  /** Checkpoint for the built-in graph; default: the first one the server reports. */
  checkpoint?: string;
  /** A local ComfyUI checkout (with .venv) to start when the server is not running. */
  installDir?: string;
  startWaitMs?: number;
  pollMs?: number;
  maxWaitMs?: number;
}

const ASPECT: Record<string, [number, number]> = { "1:1": [1, 1], "16:9": [16, 9], "9:16": [9, 16], "4:3": [4, 3], "3:4": [3, 4] };

const sampler = (model: string, latent: [string, number], steps: number, denoise: number) => ({
  class_type: "KSampler", inputs: { seed: "{{seed}}", steps, cfg: 7, sampler_name: "dpmpp_2m", scheduler: "karras", denoise, model: [model, 0], positive: ["6", 0], negative: ["7", 0], latent_image: latent },
});

/**
 * Text-to-image from ComfyUI core nodes. Checkpoints draw badly far above the size they were trained
 * on, so above that the image is composed small and then enlarged and re-detailed in a second pass.
 */
export function txt2img(checkpoint: string, width: number, height: number): { graph: Record<string, unknown>; width: number; height: number } {
  const native = /xl|pony/i.test(checkpoint) ? 1024 : 512;
  const scale = Math.max(width, height) / native;
  const twoPass = scale > 1.2;
  const shrink = (v: number) => (twoPass ? Math.max(64, Math.round(v / scale / 8) * 8) : v);
  const graph: Record<string, unknown> = {
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "{{checkpoint}}" } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: "{{width}}", height: "{{height}}", batch_size: "{{batch}}" } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: "{{prompt}}", clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: "{{negative}}", clip: ["4", 1] } },
    "3": sampler("4", ["5", 0], 28, 1),
    "8": { class_type: "VAEDecode", inputs: { samples: [twoPass ? "11" : "3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: "openforge", images: ["8", 0] } },
  };
  if (twoPass) {
    graph["10"] = { class_type: "LatentUpscaleBy", inputs: { samples: ["3", 0], upscale_method: "bislerp", scale_by: Math.round(scale * 1000) / 1000 } };
    graph["11"] = sampler("4", ["10", 0], 18, 0.5);
  }
  return { graph, width: shrink(width), height: shrink(height) };
}

/** Servers this process started, so each is launched once and stopped when the process exits. */
const started = new Map<string, ChildProcess>();

export const comfyPython = (dir: string) => path.join(dir, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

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
    if (cfg.workflow && !JSON.stringify(cfg.workflow).includes("{{prompt}}")) throw new Error("Workflow template must contain a {{prompt}} placeholder.");
  }

  capabilities(): ProviderCapabilities {
    return { id: "comfyui", displayName: "ComfyUI (local)", synthetic: false, assetCategories: ["image"], models: [this.cfg.checkpoint ?? "workflow"], supportsCancel: true, requiresCredentials: false };
  }

  async testConnection() {
    try {
      await this.ensureRunning();
      const r = await request(`${this.base}/system_stats`, { timeoutMs: 5000 });
      const j = (await r.json()) as { system?: { comfyui_version?: string } };
      return { ok: true, message: `ComfyUI reachable${j.system?.comfyui_version ? ` (v${j.system.comfyui_version})` : ""}.` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  private async up(): Promise<boolean> {
    try { await (await request(`${this.base}/system_stats`, { timeoutMs: 2000 })).arrayBuffer(); return true; } catch { return false; }
  }

  async ensureRunning(signal?: AbortSignal): Promise<void> {
    const dir = this.cfg.installDir;
    if (!dir || (await this.up())) return;
    if (!started.has(this.base)) {
      const python = comfyPython(dir);
      if (!fs.existsSync(python) || !fs.existsSync(path.join(dir, "main.py"))) throw new ProviderError(`No ComfyUI install (main.py and .venv) in ${dir}.`, false);
      const url = new URL(this.base);
      const child = spawn(python, ["main.py", "--listen", url.hostname === "localhost" ? "127.0.0.1" : url.hostname, "--port", url.port || "8188"], { cwd: dir, stdio: "ignore" });
      child.unref(); // must not keep a gateway process alive; the exit hook below stops it
      started.set(this.base, child);
      // "exit" does not fire when a signal ends the process: stop the server, then let the signal take effect.
      const stop = () => void child.kill();
      const signals = ["SIGINT", "SIGTERM"] as const;
      const onSignal = (signal: NodeJS.Signals) => { stop(); process.kill(process.pid, signal); };
      process.once("exit", stop);
      for (const s of signals) process.once(s, onSignal);
      child.once("exit", () => {
        started.delete(this.base);
        process.removeListener("exit", stop);
        for (const s of signals) process.removeListener(s, onSignal);
      });
      child.once("error", () => started.delete(this.base));
    }
    const deadline = Date.now() + (this.cfg.startWaitMs ?? 120_000);
    while (!(await this.up())) {
      if (signal?.aborted) return;
      if (!started.has(this.base)) throw new ProviderError("ComfyUI stopped while starting. Run it once from a terminal to see why.", false);
      if (Date.now() > deadline) throw new ProviderError("ComfyUI did not start in time.", false);
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  /** Checkpoints installed in ComfyUI. */
  async checkpoints(): Promise<string[]> {
    const r = await request(`${this.base}/object_info/CheckpointLoaderSimple`, { timeoutMs: 15_000 });
    const j = (await r.json()) as { CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: [string[] | string, { options?: string[] }?] } } } };
    const field = j.CheckpointLoaderSimple?.input?.required?.ckpt_name;
    return Array.isArray(field?.[0]) ? field[0] : field?.[1]?.options ?? [];
  }

  async generateImage(req: ImageGenerationRequest, ctx: ProviderContext) {
    const [aw, ah] = ASPECT[req.aspectRatio] ?? [1, 1];
    const scale = req.size / Math.max(aw, ah);
    const round8 = (n: number) => Math.max(64, Math.round(n / 8) * 8);
    await this.ensureRunning(ctx.signal);
    ctx.signal.throwIfAborted();
    let checkpoint = this.cfg.checkpoint ?? "";
    if (!this.cfg.workflow && !checkpoint) {
      checkpoint = (await this.checkpoints())[0] ?? "";
      if (!checkpoint) throw new ProviderError("ComfyUI has no checkpoint. Put a .safetensors file in ComfyUI/models/checkpoints.", false);
    }
    const size = { width: round8(aw * scale), height: round8(ah * scale) };
    const builtIn = this.cfg.workflow ? undefined : txt2img(checkpoint, size.width, size.height);
    const prompt = fillWorkflow(this.cfg.workflow ?? builtIn!.graph, {
      checkpoint,
      prompt: req.prompt, negative: req.negativePrompt ?? "", seed: req.seed ?? Math.floor(Math.random() * 2 ** 31),
      width: builtIn?.width ?? size.width, height: builtIn?.height ?? size.height, batch: req.count,
    });
    const queued = await request(`${this.base}/prompt`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, client_id: crypto.randomUUID() }),
    }, ctx.signal);
    const { prompt_id: id } = (await queued.json()) as { prompt_id?: string };
    if (!id) throw new ProviderError("ComfyUI did not return a prompt_id.", false);

    const onAbort = () => { void fetch(`${this.base}/interrupt`, { method: "POST" }).catch(() => undefined); };
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const deadline = Date.now() + (this.cfg.maxWaitMs ?? 20 * 60_000);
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
