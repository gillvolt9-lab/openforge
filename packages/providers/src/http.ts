import { ProviderError } from "@openforge/generation-engine";

/** fetch with a timeout and an external abort signal; maps HTTP failures to ProviderError. */
export async function request(url: string, init: RequestInit & { timeoutMs?: number; secrets?: string[] }, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 120_000);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: sig });
  } catch (e) {
    if (signal?.aborted) throw new ProviderError("Cancelled", false);
    throw new ProviderError(`Network error contacting ${new URL(url).host}: ${scrub(e instanceof Error ? e.message : String(e), init.secrets)}`, true);
  }
  if (res.ok) return res;
  const body = scrub((await res.text().catch(() => "")).slice(0, 500), init.secrets);
  const retryable = res.status === 429 || res.status >= 500;
  throw new ProviderError(`HTTP ${res.status} from ${new URL(url).host}${body ? `: ${body}` : ""}`, retryable);
}

/** Remove credentials from any text that may end up in logs or error messages. */
export function scrub(text: string, secrets: string[] = []): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join("[redacted]");
  return out.replace(/(sk-[A-Za-z0-9_-]{8,})/g, "[redacted]").replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]");
}
