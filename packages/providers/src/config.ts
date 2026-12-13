import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { ImageProvider } from "@openforge/generation-engine";
import { ComfyUiProvider } from "./comfyui.js";
import type { CredentialStore } from "./credentials.js";
import { OpenAiImageProvider } from "./openai-images.js";

/** Non-secret provider settings. API keys live only in the credential store. */
export const ProviderConfigFile = z.object({
  openai: z.object({ model: z.string().min(1), baseUrl: z.string().optional(), pricePerImageUsd: z.number().nonnegative().optional() }).strict().optional(),
  comfyui: z.object({ baseUrl: z.string(), workflowFile: z.string() }).strict().optional(),
  /** Daily cap on estimated spend (USD) across providers; enforced only where cost data exists. */
  spendLimitUsdPerDay: z.number().positive().optional(),
}).strict();
export type ProviderConfigFile = z.infer<typeof ProviderConfigFile>;

/** Root for per-user OpenForge data (`$OPENFORGE_HOME`, default `~/.openforge`). */
export const openforgeHome = () => process.env.OPENFORGE_HOME ?? path.join(os.homedir(), ".openforge");

export const defaultConfigPath = () => process.env.OPENFORGE_PROVIDERS ?? path.join(openforgeHome(), "providers.json");

export function loadProviderConfig(file = defaultConfigPath()): ProviderConfigFile {
  if (!fs.existsSync(file)) return {};
  return ProviderConfigFile.parse(JSON.parse(fs.readFileSync(file, "utf8")));
}

export function saveProviderConfig(cfg: ProviderConfigFile, file = defaultConfigPath()): void {
  const parsed = ProviderConfigFile.parse(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(parsed, null, 2) + "\n", { mode: 0o600 });
}

export interface BuiltProviders { providers: ImageProvider[]; warnings: string[]; spendLimitUsdPerDay?: number }

/** Instantiate every configured provider that has what it needs; explain what was skipped. */
export async function buildProviders(cfg: ProviderConfigFile, creds: CredentialStore): Promise<BuiltProviders> {
  const providers: ImageProvider[] = [];
  const warnings: string[] = [];
  if (cfg.openai) {
    const key = await creds.get("openai");
    if (!key) warnings.push(`openai: configured but no API key found in ${creds.name}.`);
    else try { providers.push(new OpenAiImageProvider({ apiKey: key, ...cfg.openai })); } catch (e) { warnings.push(`openai: ${(e as Error).message}`); }
  }
  if (cfg.comfyui) {
    try {
      const workflow = JSON.parse(fs.readFileSync(cfg.comfyui.workflowFile, "utf8"));
      providers.push(new ComfyUiProvider({ baseUrl: cfg.comfyui.baseUrl, workflow }));
    } catch (e) { warnings.push(`comfyui: ${(e as Error).message}`); }
  }
  return { providers, warnings, spendLimitUsdPerDay: cfg.spendLimitUsdPerDay };
}
