import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { AudioProvider, ImageProvider, Model3DProvider } from "@openforge/generation-engine";
import { ComfyUiProvider } from "./comfyui.js";
import type { CredentialStore } from "./credentials.js";
import { ApiImageProvider } from "./images.js";
import { ElevenLabsProvider, MeshyProvider } from "./media.js";
import { PRESET_IDS, PRESETS } from "./presets.js";
import { textModel, type TextModel } from "./text.js";

/** One API account. Its id is also the credential-store account name. */
export const Connection = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/, "lower-case letters, digits, - and _"),
  preset: z.enum(PRESET_IDS),
  baseUrl: z.string().optional(),
  textModel: z.string().max(200).optional(),
  imageModel: z.string().max(200).optional(),
  pricePerImageUsd: z.number().nonnegative().optional(),
}).strict();
export type Connection = z.infer<typeof Connection>;

export const ComfyConnection = z.object({
  baseUrl: z.string().default("http://127.0.0.1:8188"),
  workflowFile: z.string().optional(),
  checkpoint: z.string().optional(),
  /** Folder of a local ComfyUI install; the desktop app starts it when needed. */
  installDir: z.string().optional(),
}).strict();

/** Non-secret provider settings. API keys live only in the credential store. */
export const ProviderConfigFile = z.preprocess((raw) => {
  // The first releases had a single "openai" block; read it as a connection.
  if (!raw || typeof raw !== "object" || !("openai" in raw)) return raw;
  const { openai, connections, ...rest } = raw as { openai: Record<string, unknown>; connections?: unknown[] };
  const { model, ...other } = openai ?? {};
  // The old block stored the host only; connections store the API root.
  if (typeof other.baseUrl === "string" && /^https?:\/\/[^/]+\/?$/.test(other.baseUrl)) other.baseUrl = `${other.baseUrl.replace(/\/$/, "")}/v1`;
  return { ...rest, connections: [...(connections ?? []), { id: "openai", preset: "openai", imageModel: model, ...other }] };
}, z.object({
  connections: z.array(Connection).max(30).default([]).refine((c) => new Set(c.map((x) => x.id)).size === c.length, "connection ids must be unique"),
  comfyui: ComfyConnection.optional(),
  /** Who uploaded Roblox assets belong to. The Open Cloud key is stored under the account "roblox". */
  roblox: z.object({ userId: z.string().regex(/^\d{1,20}$/).optional(), groupId: z.string().regex(/^\d{1,20}$/).optional() }).strict().optional(),
  defaultImage: z.string().optional(),
  defaultText: z.string().optional(),
  /** Daily cap on estimated spend (USD) across providers; enforced only where cost data exists. */
  spendLimitUsdPerDay: z.number().positive().optional(),
}).strict());
export type ProviderConfigFile = z.infer<typeof ProviderConfigFile>;

/** Root for per-user OpenForge data (`$OPENFORGE_HOME`, default `~/.openforge`). */
export const openforgeHome = () => process.env.OPENFORGE_HOME ?? path.join(os.homedir(), ".openforge");

export const defaultConfigPath = () => process.env.OPENFORGE_PROVIDERS ?? path.join(openforgeHome(), "providers.json");

export function loadProviderConfig(file = defaultConfigPath()): ProviderConfigFile {
  return ProviderConfigFile.parse(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});
}

export function saveProviderConfig(cfg: unknown, file = defaultConfigPath()): void {
  const parsed = ProviderConfigFile.parse(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(parsed, null, 2) + "\n", { mode: 0o600 });
}

export interface BuiltProviders { providers: Array<ImageProvider | Model3DProvider | AudioProvider>; text: TextModel[]; warnings: string[]; spendLimitUsdPerDay?: number; defaultImage?: string; defaultText?: string }

/** Instantiate every configured provider that has what it needs; explain what was skipped. */
export async function buildProviders(cfg: ProviderConfigFile, creds: CredentialStore): Promise<BuiltProviders> {
  const providers: BuiltProviders["providers"] = [];
  const text: TextModel[] = [];
  const warnings: string[] = [];
  for (const c of cfg.connections) {
    const preset = PRESETS[c.preset];
    const apiKey = await creds.get(c.id);
    if (preset.needsKey && !apiKey) { warnings.push(`${c.id}: configured but no API key found in ${creds.name}.`); continue; }
    if (preset.media) {
      try {
        const media = { id: c.id, baseUrl: c.baseUrl || preset.baseUrl, apiKey: apiKey! };
        providers.push(preset.media === "model3d" ? new MeshyProvider(media) : new ElevenLabsProvider(media));
      } catch (e) { warnings.push(`${c.id}: ${(e as Error).message}`); }
      continue;
    }
    const textName = c.textModel ?? preset.defaultTextModel;
    try {
      if (textName) text.push(textModel({ id: c.id, preset: c.preset, baseUrl: c.baseUrl || preset.baseUrl, model: textName, apiKey }));
      if (c.imageModel && preset.image) providers.push(new ApiImageProvider({ id: c.id, label: preset.label, flavor: preset.image, baseUrl: c.baseUrl || preset.imageBaseUrl || preset.baseUrl, model: c.imageModel, apiKey, pricePerImageUsd: c.pricePerImageUsd }));
    } catch (e) { warnings.push(`${c.id}: ${(e as Error).message}`); }
  }
  if (cfg.comfyui) {
    try {
      const { workflowFile, baseUrl, checkpoint, installDir } = cfg.comfyui;
      providers.push(new ComfyUiProvider({ baseUrl, checkpoint, installDir, workflow: workflowFile ? JSON.parse(fs.readFileSync(workflowFile, "utf8")) : undefined }));
    } catch (e) { warnings.push(`comfyui: ${(e as Error).message}`); }
  }
  return { providers, text, warnings, spendLimitUsdPerDay: cfg.spendLimitUsdPerDay, defaultImage: cfg.defaultImage, defaultText: cfg.defaultText };
}
