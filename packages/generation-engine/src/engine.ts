import crypto from "node:crypto";
import { AudioRequest, ImageGenerationRequest, Model3DRequest, type AssetRecord, type JobStatus, type ProviderCapabilities, IMAGE_PRESETS, IMAGE_PRESET_NEGATIVE } from "@openforge/shared-types";
import type { UsageLedger, VisualProfile } from "@openforge/core";
import { AssetStore } from "./asset-store.js";
import { finishImage } from "./image-ops.js";
import { ProviderError, type GeneratedFile, type AudioProvider, type ImageProvider, type Model3DProvider, type ProviderContext, type UsageReport } from "./provider.js";

export interface Job {
  id: string;
  kind: Kind;
  status: JobStatus;
  progress: number;
  provider: string;
  attempts: number;
  request: ImageGenerationRequest | Model3DRequest | AudioRequest;
  /** Prompt actually sent to the provider (original + project style brief). */
  promptSent: string;
  profileVersion?: number;
  assets: AssetRecord[];
  error?: string;
  createdAt: string;
  finishedAt?: string;
  usage?: UsageReport;
}

export interface EngineOptions {
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  /** Max jobs running at once (simple rate limit). */
  concurrency?: number;
  /** Project visual profile used to augment prompts. */
  visualProfile?: VisualProfile;
  /** Records estimated spend; required for spendLimitUsdPerDay. */
  usage?: UsageLedger;
  /** Refuse jobs whose estimated cost would take today's spend over this (needs provider cost data). */
  spendLimitUsdPerDay?: number;
}

export class SpendLimitError extends Error {
  constructor(message: string) { super(message); this.name = "SpendLimitError"; }
}

type Exec = (ctx: ProviderContext) => Promise<{ files: GeneratedFile[]; usage?: UsageReport }>;
type AnyProvider = ImageProvider | Model3DProvider | AudioProvider;
type Kind = "image" | "model3d" | "audio";
const NOUN: Record<Kind, string> = { image: "image", model3d: "3D model", audio: "audio" };

/** Routes generation requests to registered providers and tracks async jobs. */
export class GenerationEngine {
  private readonly providers = new Map<string, AnyProvider>();
  private readonly jobs = new Map<string, Job>();
  private readonly aborts = new Map<string, AbortController>();
  private readonly waiters = new Map<string, Promise<void>>();
  private readonly defaults = new Map<Kind, string>();
  private running = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly store: AssetStore, private readonly opts: EngineOptions = {}) {}

  register(provider: AnyProvider, opts: { default?: boolean } = {}): void {
    const caps = provider.capabilities();
    this.providers.set(caps.id, provider);
    for (const kind of ["image", "model3d", "audio"] as const) {
      if (caps.assetCategories.includes(kind) && (opts.default || !this.defaults.has(kind))) this.defaults.set(kind, caps.id);
    }
  }

  getProvider(id: string): AnyProvider | undefined {
    return this.providers.get(id);
  }

  listProviders(): ProviderCapabilities[] {
    return [...this.providers.values()].map((p) => p.capabilities());
  }

  private pick(kind: Kind, requested: string | undefined, model: string | undefined): { id: string; provider: AnyProvider } {
    const id = requested ?? this.defaults.get(kind);
    const provider = id ? this.providers.get(id) : undefined;
    if (!id || !provider) throw new Error(`Unknown provider: ${id ?? "(none registered)"}`);
    const caps = provider.capabilities();
    if (!caps.assetCategories.includes(kind)) throw new Error(`Provider ${id} does not support ${NOUN[kind]} generation.`);
    if (model && !caps.models.includes(model)) throw new Error(`Provider ${id} has no model "${model}".`);
    return { id, provider };
  }

  private checkSpend(provider: ImageProvider, request: ImageGenerationRequest): void {
    const limit = this.opts.spendLimitUsdPerDay;
    if (limit === undefined) return;
    if (!this.opts.usage) throw new SpendLimitError("A spend limit is configured but no usage ledger is attached.");
    const est = provider.estimateCostUsd?.(request);
    if (est === undefined) throw new SpendLimitError(`A daily spend limit is set but provider "${provider.capabilities().id}" has no cost data. Configure a price (e.g. pricePerImageUsd) or remove the limit.`);
    const spent = this.opts.usage.today();
    if (spent + est > limit) throw new SpendLimitError(`Daily spend limit $${limit.toFixed(2)} would be exceeded (spent $${spent.toFixed(2)}, this job ~$${est.toFixed(2)}).`);
  }

  /** Up to three of the project's style references that match the request. */
  private references(prompt: string): Array<{ mime: string; data: Uint8Array }> {
    return (this.opts.visualProfile?.retrieve(prompt, { limit: 3 }).references ?? []).flatMap((ref) => {
      const ext = ref.file.split(".").pop()!.toLowerCase();
      try {
        return [{ mime: `image/${ext === "jpg" ? "jpeg" : ext}`, data: this.store.readProjectFile(ref.file) }];
      } catch { return []; }
    });
  }

  private styled(prompt: string, useProfile: boolean): { sent: string; negative?: string; profileVersion?: number } {
    if (!useProfile || !this.opts.visualProfile) return { sent: prompt };
    const ctx = this.opts.visualProfile.retrieve(prompt);
    if (!ctx.brief && !ctx.negative) return { sent: prompt };
    return { sent: ctx.brief ? `${prompt}\n\nProject style: ${ctx.brief}` : prompt, negative: ctx.negative || undefined, profileVersion: ctx.profileVersion };
  }

  /** Validate, enqueue and return immediately; poll with `getJob`. */
  submitImage(input: unknown): Job {
    const request = ImageGenerationRequest.parse(input);
    const { id, provider } = this.pick("image", request.provider, request.model);
    this.checkSpend(provider as ImageProvider, request);
    const preset = IMAGE_PRESETS[request.preset];
    const styled = this.styled([request.prompt, preset.prompt].filter(Boolean).join(", "), request.useVisualProfile);
    const negative = [request.negativePrompt, preset.negative, preset.prompt && IMAGE_PRESET_NEGATIVE, styled.negative].filter(Boolean).join(", ") || undefined;
    const sent = { ...request, prompt: styled.sent, negativePrompt: negative };
    const style = styled;
    const references = request.useVisualProfile ? this.references(request.prompt) : [];
    return this.launch("image", id, request, style, async (ctx) => {
      const out = await (provider as ImageProvider).generateImage(sent, { ...ctx, ...(references.length ? { references } : {}) });
      return { ...out, files: out.files.map((f) => ({ ...f, ...finishImage(f.data, request.preset) })) };
    });
  }

  submitModel(input: unknown): Job {
    const request = Model3DRequest.parse(input);
    const { id, provider } = this.pick("model3d", request.provider, request.model);
    const style = this.styled(request.prompt, request.useVisualProfile);
    const sent = style.profileVersion ? { ...request, prompt: style.sent } : request;
    return this.launch("model3d", id, request, style, (ctx) => (provider as Model3DProvider).generateModel(sent, ctx));
  }

  submitAudio(input: unknown): Job {
    const request = AudioRequest.parse(input);
    const { id, provider } = this.pick("audio", request.provider, request.model);
    // no audio pricing data, so a configured spend limit blocks audio rather than guessing a cost
    if (this.opts.spendLimitUsdPerDay !== undefined) throw new SpendLimitError("A daily spend limit is set and audio has no cost data. Remove the limit to generate audio.");
    return this.launch("audio", id, request, { sent: request.prompt }, (ctx) => (provider as AudioProvider).generateAudio(request, ctx));
  }

  private launch(kind: Job["kind"], providerId: string, request: Job["request"], style: { sent: string; profileVersion?: number }, exec: Exec): Job {
    const job: Job = {
      id: crypto.randomUUID(), kind, status: "queued", progress: 0, provider: providerId, attempts: 0, request,
      promptSent: style.sent, profileVersion: style.profileVersion, assets: [], createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    const ac = new AbortController();
    this.aborts.set(job.id, ac);
    this.waiters.set(job.id, this.run(job, this.providers.get(providerId)!.capabilities(), exec, ac));
    return job;
  }

  getJob(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  listJobs(): Job[] {
    return [...this.jobs.values()].reverse();
  }

  /** Resolve when a job reaches a terminal state. */
  async waitFor(id: string): Promise<Job> {
    await this.waiters.get(id);
    const job = this.jobs.get(id);
    if (!job) throw new Error(`Unknown job: ${id}`);
    return job;
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job || job.status === "succeeded" || job.status === "failed" || job.status === "cancelled") return false;
    this.aborts.get(id)?.abort();
    if (job.status === "queued") this.finish(job, "cancelled");
    return true;
  }

  private finish(job: Job, status: JobStatus, error?: string) {
    if (job.status === "cancelled" && status !== "cancelled") return;
    job.status = status;
    job.finishedAt = new Date().toISOString();
    if (error) job.error = error;
  }

  private async acquire(): Promise<void> {
    const limit = this.opts.concurrency ?? 2;
    if (this.running < limit) { this.running++; return; }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.running++;
  }

  private release() {
    this.running--;
    this.queue.shift()?.();
  }

  private async run(job: Job, caps: ProviderCapabilities, exec: Exec, ac: AbortController): Promise<void> {
    await this.acquire();
    try {
      if (ac.signal.aborted) return this.finish(job, "cancelled");
      job.status = "running";
      const maxAttempts = this.opts.maxAttempts ?? 3;
      for (;;) {
        job.attempts++;
        try {
          const res = await exec({ signal: ac.signal, onProgress: (f) => (job.progress = f) });
          // Persisting validates every output; invalid provider output fails the job.
          job.assets = res.files.map((f) => this.store.add(f, { provider: caps.id, synthetic: caps.synthetic, prompt: job.request.prompt, profileVersion: job.profileVersion, promptSent: job.profileVersion ? job.promptSent : undefined }));
          job.usage = res.usage;
          if (res.usage?.estimatedCostUsd) this.opts.usage?.add(caps.id, res.usage.estimatedCostUsd, res.usage.units);
          job.progress = 1;
          return this.finish(job, "succeeded");
        } catch (err) {
          if (ac.signal.aborted) return this.finish(job, "cancelled");
          const retryable = err instanceof ProviderError && err.retryable;
          if (retryable && job.attempts < maxAttempts) {
            await new Promise((r) => setTimeout(r, (this.opts.retryBaseDelayMs ?? 200) * 2 ** (job.attempts - 1)));
            continue;
          }
          return this.finish(job, "failed", err instanceof Error ? err.message : String(err));
        }
      }
    } finally {
      this.release();
    }
  }
}
