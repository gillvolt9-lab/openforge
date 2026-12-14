import type { AssetCategory, AudioRequest, ImageGenerationRequest, Model3DRequest, ProviderCapabilities } from "@openforge/shared-types";

export interface GeneratedFile {
  /** Raw bytes of the produced file. */
  data: Uint8Array;
  format: string;
  width?: number;
  height?: number;
  model: string;
  category: AssetCategory;
  license: { name: string; notes?: string };
}

export interface ProviderContext {
  signal: AbortSignal;
  /** Report progress in [0,1]. */
  onProgress(fraction: number): void;
  /** The project's style reference images, for services that accept them. */
  references?: Array<{ mime: string; data: Uint8Array }>;
}

/** Errors a provider can mark as safe to retry (rate limit, transient network). */
export class ProviderError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
  }
}

export interface UsageReport {
  /** Estimated cost in USD where the provider publishes pricing; undefined otherwise. */
  estimatedCostUsd?: number;
  units?: number;
}

/**
 * The contract every image provider implements. Real providers (hosted APIs,
 * ComfyUI, ...) and the mock provider are interchangeable behind it.
 */
export interface ImageProvider {
  capabilities(): ProviderCapabilities;
  /** Verify credentials/connectivity. Must not spend money. */
  testConnection(): Promise<{ ok: boolean; message: string }>;
  /** Estimated cost of a request in USD, or undefined when no pricing data is available. */
  estimateCostUsd?(req: ImageGenerationRequest): number | undefined;
  generateImage(req: ImageGenerationRequest, ctx: ProviderContext): Promise<{ files: GeneratedFile[]; usage?: UsageReport }>;
}

/** Contract for sound and music providers. */
export interface AudioProvider {
  capabilities(): ProviderCapabilities;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  generateAudio(req: AudioRequest, ctx: ProviderContext): Promise<{ files: GeneratedFile[]; usage?: UsageReport }>;
}

/** Contract for 3D providers. Outputs must be GLB; the engine inspects and validates them. */
export interface Model3DProvider {
  capabilities(): ProviderCapabilities;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  generateModel(req: Model3DRequest, ctx: ProviderContext): Promise<{ files: GeneratedFile[]; usage?: UsageReport }>;
}
