# Writing a provider

Implement `ImageProvider` (`packages/generation-engine/src/provider.ts`):

- `capabilities()` — id, display name, asset categories, models, `synthetic` (true only for fakes), cancel support, credential requirement.
- `testConnection()` — must not spend money.
- `generateImage(req, { signal, onProgress })` — return `GeneratedFile[]` (+ optional `UsageReport`). Honour `signal`. Throw `ProviderError(msg, retryable)`; only `retryable: true` is retried (exponential backoff, default 3 attempts).

The engine validates every output (PNG header check today) before it enters the library; invalid output fails the job. Register with `engine.register(provider)`. Never log or return credentials; use the OS keychain (planned) rather than files. Do not invent API endpoints: cite the vendor docs your adapter follows in its file header.
Test with `tests/generation.test.ts` as a template.

## 3D providers
Implement `Model3DProvider.generateModel` returning GLB files (`category: "model3d"`). The asset store runs `inspectGlb` on every output: a corrupt GLB or one with error-level issues fails the job; warnings (triangle budget, scale, missing UVs/normals) are stored in `asset.geometry.issues`.

## Credentials and configuration
- Non-secret settings: `$OPENFORGE_HOME/providers.json` (default `~/.openforge`, mode 600, validated; unknown keys such as an `apiKey` are **rejected**).
- Secrets: `CredentialStore` — macOS Keychain (written through `security -i` on stdin, never argv) then `OPENFORGE_KEY_<PROVIDER>` env vars. Linux/Windows stores are not implemented (env only). Keys are scrubbed from provider errors and never returned by any MCP tool.
- Built-in adapters: **OpenAI Images** (model name required — none hard-coded, as OpenAI retires models; sizes limited to the documented set) and **ComfyUI** (loopback only; you supply an API-format workflow with `{{prompt}} {{negative}} {{seed}} {{width}} {{height}} {{batch}}`). Both are written from vendor docs and tested only against local fake servers.
- Spend limits: set `spendLimitUsdPerDay`; enforced only where a provider can estimate cost (OpenAI needs your `pricePerImageUsd`); otherwise jobs are refused rather than silently unlimited. Estimates are not billing.
