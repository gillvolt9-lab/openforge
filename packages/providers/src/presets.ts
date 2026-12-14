/** Built-in API presets. "custom" covers any other OpenAI-compatible service (Groq, Mistral, Together, LM Studio, ...). */
export const PRESET_IDS = ["openai", "anthropic", "gemini", "openrouter", "nvidia", "ollama", "custom", "meshy", "elevenlabs"] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export type ImageFlavor = "openai" | "openrouter" | "gemini" | "nvidia";

export interface Preset {
  label: string;
  baseUrl: string;
  /** Image API shape, or null when the service has no image generation. */
  image: ImageFlavor | null;
  /** Image endpoint root when it differs from the chat one. */
  imageBaseUrl?: string;
  needsKey: boolean;
  /** 3D or audio services; they have no text or image models. */
  media?: "model3d" | "audio";
  defaultTextModel?: string;
  imageModelHint?: string;
}

export const PRESETS: Record<PresetId, Preset> = {
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", image: "openai", needsKey: true, imageModelHint: "see OpenAI's image models" },
  anthropic: { label: "Anthropic", baseUrl: "https://api.anthropic.com", image: null, needsKey: true, defaultTextModel: "claude-opus-5-5" },
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", image: "gemini", imageBaseUrl: "https://generativelanguage.googleapis.com/v1beta", needsKey: true, imageModelHint: "a Gemini image model" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", image: "openrouter", needsKey: true, imageModelHint: "e.g. bytedance-seed/seedream-4.5" },
  nvidia: { label: "NVIDIA", baseUrl: "https://integrate.api.nvidia.com/v1", image: "nvidia", imageBaseUrl: "https://ai.api.nvidia.com/v1/genai", needsKey: true, imageModelHint: "e.g. black-forest-labs/flux.2-klein-4b" },
  ollama: { label: "Ollama (local)", baseUrl: "http://127.0.0.1:11434/v1", image: null, needsKey: false },
  custom: { label: "Custom (OpenAI-compatible)", baseUrl: "", image: "openai", needsKey: false },
  meshy: { label: "Meshy (3D models)", baseUrl: "https://api.meshy.ai", image: null, needsKey: true, media: "model3d" },
  elevenlabs: { label: "ElevenLabs (sound and music)", baseUrl: "https://api.elevenlabs.io", image: null, needsKey: true, media: "audio" },
};

/** Services whose model/key listing rejects a bad key, so a successful test proves the key. */
export function provesKey(baseUrl: string): boolean {
  return /^https:\/\/(api\.meshy\.ai|api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|openrouter\.ai)\//.test(`${baseUrl}/`);
}

export function testMessage(label: string, baseUrl: string, hasKey: boolean): string {
  if (hasKey && provesKey(baseUrl)) return `${label} accepted the key.`;
  return `${label} is reachable.${hasKey ? " The key is only checked when you generate." : ""}`;
}

/** A key is only ever sent over TLS or to this machine. */
export function checkBaseUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error(`Invalid base URL: "${url}"`); }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))) throw new Error("Base URL must be https (or http on this computer).");
  return url.replace(/\/+$/, "");
}
