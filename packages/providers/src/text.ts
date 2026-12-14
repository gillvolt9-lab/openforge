/** Text models, used to draft UI / scene / animation specs from a description. */
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError } from "@openforge/generation-engine";
import { request, scrub } from "./http.js";
import { ElevenLabsProvider, MeshyProvider } from "./media.js";
import { checkBaseUrl, PRESETS, testMessage, type PresetId } from "./presets.js";

export interface TextModel {
  id: string;
  label: string;
  model: string;
  /** The prompts must ask for a JSON object: some services are switched into JSON mode. */
  complete(system: string, user: string, signal?: AbortSignal): Promise<string>;
}

export interface TextConfig { id: string; preset: PresetId; baseUrl: string; model: string; apiKey?: string }

const auth = (key?: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

/** Always an explicit key: without one the SDK would pick up credentials stored on this machine. */
function anthropicClient(apiKey: string | undefined, baseURL: string): Anthropic {
  if (!apiKey) throw new Error("Anthropic needs an API key.");
  return new Anthropic({ apiKey, baseURL, authToken: null });
}

/** Model ids offered by the service, for the settings picker. */
export async function listModels(cfg: Omit<TextConfig, "model">): Promise<string[]> {
  const base = checkBaseUrl(cfg.baseUrl);
  if (cfg.preset === "anthropic") {
    const client = anthropicClient(cfg.apiKey, base);
    const out: string[] = [];
    for await (const m of client.models.list()) out.push(m.id);
    return out;
  }
  const r = await request(`${base}/models`, { headers: auth(cfg.apiKey), timeoutMs: 15_000, secrets: cfg.apiKey ? [cfg.apiKey] : [] });
  const j = (await r.json()) as { data?: Array<{ id?: string }> };
  return (j.data ?? []).map((m) => (m.id ?? "").replace(/^models\//, "")).filter(Boolean).sort();
}

/** Check an account without spending anything. */
export async function testAccount(cfg: Omit<TextConfig, "model">): Promise<{ ok: boolean; message: string }> {
  try {
    const base = checkBaseUrl(cfg.baseUrl);
    if (PRESETS[cfg.preset].media) {
      const media = { id: cfg.id, baseUrl: base, apiKey: cfg.apiKey ?? "" };
      if (!cfg.apiKey) throw new Error("Store an API key first.");
      return (PRESETS[cfg.preset].media === "model3d" ? new MeshyProvider(media) : new ElevenLabsProvider(media)).testConnection();
    }
    if (cfg.preset === "openrouter") await (await request(`${base}/key`, { headers: auth(cfg.apiKey), timeoutMs: 15_000, secrets: cfg.apiKey ? [cfg.apiKey] : [] })).arrayBuffer();
    else await listModels(cfg);
    return { ok: true, message: testMessage(PRESETS[cfg.preset].label, base, !!cfg.apiKey) };
  } catch (e) {
    return { ok: false, message: scrub(e instanceof Error ? e.message : String(e), cfg.apiKey ? [cfg.apiKey] : []) };
  }
}

/** Models that accept the server-side refusal fallback (per Anthropic's docs). */
const FALLBACK = /^claude-(opus-5|opus-5-5|fable-5-1|sonnet-5-5)$/;

function anthropic(cfg: TextConfig): TextModel {
  const base = checkBaseUrl(cfg.baseUrl);
  const client = anthropicClient(cfg.apiKey, base);
  return {
    id: cfg.id, label: PRESETS.anthropic.label, model: cfg.model,
    async complete(system, user, signal) {
      const params = { model: cfg.model, max_tokens: 32000, system, messages: [{ role: "user" as const, content: user }] };
      try {
        // Streaming avoids HTTP timeouts on long outputs; the fallback re-serves a declined request on another model.
        const stream = FALLBACK.test(cfg.model) && base === PRESETS.anthropic.baseUrl
          ? client.beta.messages.stream({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, { signal })
          : client.messages.stream(params, { signal });
        const message = (await stream.finalMessage()) as { stop_reason: string | null; content: Array<{ type: string; text?: string }> };
        if (message.stop_reason === "refusal") throw new ProviderError("The model declined this request.", false);
        if (message.stop_reason === "max_tokens") throw new ProviderError("The answer was cut off; describe something smaller.", false);
        return message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      } catch (e) {
        if (e instanceof ProviderError) throw e;
        if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic rejected the API key.", false);
        if (e instanceof Anthropic.NotFoundError) throw new ProviderError(`Anthropic has no model "${cfg.model}".`, false);
        if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic rate limit reached; try again shortly.", true);
        throw new ProviderError(scrub(e instanceof Error ? e.message : String(e), cfg.apiKey ? [cfg.apiKey] : []), e instanceof Anthropic.APIConnectionError);
      }
    },
  };
}

export function textModel(cfg: TextConfig): TextModel {
  if (!cfg.model) throw new Error(`${PRESETS[cfg.preset].label} needs a text model name.`);
  if (cfg.preset === "anthropic") return anthropic(cfg);
  const base = checkBaseUrl(cfg.baseUrl);
  const label = PRESETS[cfg.preset].label;
  return {
    id: cfg.id, label, model: cfg.model,
    async complete(system, user, signal) {
      // OpenAI's newer models only accept max_completion_tokens; most compatible services only know max_tokens.
      const cap = cfg.preset === "openai" ? { max_completion_tokens: 32000 } : { max_tokens: cfg.preset === "gemini" ? 16000 : 8000 };
      // Every caller asks for a JSON object; these two enforce it server-side.
      const json = cfg.preset === "openai" || cfg.preset === "ollama" ? { response_format: { type: "json_object" } } : {};
      const res = await request(`${base}/chat/completions`, {
        method: "POST", headers: { "content-type": "application/json", ...auth(cfg.apiKey) }, timeoutMs: 300_000, secrets: cfg.apiKey ? [cfg.apiKey] : [],
        body: JSON.stringify({ model: cfg.model, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...cap, ...json }),
      }, signal);
      const j = (await res.json()) as { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
      const choice = j.choices?.[0];
      if (choice?.finish_reason === "length") throw new ProviderError("The answer was cut off; describe something smaller.", false);
      const text = choice?.message?.content;
      if (!text) throw new ProviderError(`${label} returned no text.`, false);
      return text;
    },
  };
}
