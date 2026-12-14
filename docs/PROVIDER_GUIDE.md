# Providers

## Using them
Open **Settings**, choose a provider, **Add provider**, fill in a model, paste your key and **Store key**. **List models** shows what the service offers; **Test** checks the account without spending.

| Provider | Text | Images | Notes |
|---|---|---|---|
| OpenAI | yes | yes | |
| Anthropic | yes (default `claude-opus-5-5`) | no | Anthropic has no image generation |
| Google Gemini | yes | yes | |
| OpenRouter | yes | yes | |
| NVIDIA | yes | yes | Image request shape is the least certain one |
| Ollama | yes | no | Local, no key |
| Custom | yes | yes | Any OpenAI-compatible URL (Groq, Mistral, Together, LM Studio, ...) |
| ComfyUI | no | yes | Local, no key |
| Meshy | no | no | 3D models (GLB, at most 20,000 triangles) |
| ElevenLabs | no | no | Sound effects and music (MP3) |

Add the same provider twice to keep two accounts or two models. Model names are yours to enter: none is hard-coded except the Anthropic default, because vendors retire models.

**Describe it** (UI, Scene and Animation builders) sends your description, the project's visual style and the spec rules to the text model you pick. The reply is data only and must pass the same validator as a hand-written spec.

### Local ComfyUI
Install [ComfyUI](https://github.com/Comfy-Org/ComfyUI) with a `.venv` inside its folder and put a checkpoint in `models/checkpoints`. In Settings, **Use it** (found automatically in `~/ComfyUI`) or enter the folder. OpenForge starts it when needed and stops it on quit. A custom API-format workflow may use `{{prompt}} {{negative}} {{seed}} {{width}} {{height}} {{batch}} {{checkpoint}}`.

### Upload to Roblox
In Settings, enter your Roblox user id (or a group id) and an Open Cloud API key with asset read and write access. **Upload to Roblox** on a library asset then works (PNG, JPEG, GLB, FBX, MP3, OGG, WAV, up to 20 MB). Every upload asks you to confirm: it goes to moderation, counts against your quota, and OpenForge cannot remove it. The result is an `rbxassetid://` you can use as an item icon in a designed screen. Agents cannot upload.

### Image tools
In the Asset Library, **Cut out** removes a plain background, **Split** separates a sheet into sprites, and **Texture maps** makes a tiling colour map with normal and roughness estimated from brightness. They are pixel operations, not AI: busy backgrounds will not separate.

### Image quality
**Kind of art** in AI Studio (icon, character, environment, texture, thumbnail) adds wording that lifts the result. The built-in ComfyUI workflow composes at the checkpoint's native size, then enlarges and re-details; 1024px takes several times longer than 512px. The checkpoint matters most: a fine-tuned or larger one in `models/checkpoints` (set its file name in Settings) will beat the base Stable Diffusion 1.5.

### Small local text models
Models of a few billion parameters often return invalid specs, especially for UI. Use a larger local model or a hosted one if drafting keeps failing.

# Writing a provider

Implement `ImageProvider` (`packages/generation-engine/src/provider.ts`):

- `capabilities()` — id, display name, asset categories, models, `synthetic` (true only for fakes), cancel support, credential requirement.
- `testConnection()` — must not spend money.
- `generateImage(req, { signal, onProgress })` — return `GeneratedFile[]` (+ optional `UsageReport`). Honour `signal`. Throw `ProviderError(msg, retryable)`; only `retryable: true` is retried (exponential backoff, default 3 attempts).

The engine validates every output (PNG header check today) before it enters the library; invalid output fails the job. Register with `engine.register(provider)`. Never log or return credentials; keep them in the credential store, never in files. Do not invent API endpoints: cite the vendor docs your adapter follows in its file header.
Test with `tests/generation.test.ts` as a template.

## 3D providers
Implement `Model3DProvider.generateModel` returning GLB files (`category: "model3d"`). The asset store runs `inspectGlb` on every output: a corrupt GLB or one with error-level issues fails the job; warnings (triangle budget, scale, missing UVs/normals) are stored in `asset.geometry.issues`.

## Credentials and configuration
- Non-secret settings: `$OPENFORGE_HOME/providers.json` (default `~/.openforge`, mode 600, validated; unknown keys such as an `apiKey` are **rejected**). The older `openai` block is still read.
- Secrets: macOS Keychain (service `openforge`, account = connection id), written through `security -i` on stdin, never argv; otherwise `OPENFORGE_KEY_<ID>` environment variables. Keys are scrubbed from provider errors and never returned by any MCP tool.
- Keys are only sent over https, or to this computer.
- Spend limits: `spendLimitUsdPerDay` covers image jobs where a cost is known (your price per image, or the cost OpenRouter reports); otherwise the job is refused. Text requests are not counted. Estimates are not billing.
