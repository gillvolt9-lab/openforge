/**
 * Upload an asset with Roblox Open Cloud (create.roblox.com/docs/cloud/guides/usage-assets, read 2026-12-14):
 * multipart POST /assets/v1/assets {request, fileContent} with x-api-key, then poll GET /assets/v1/operations/{id}.
 * This publishes to the user's Roblox account and counts against their upload quota, so callers must confirm first.
 */
import { request } from "./http.js";
import { checkBaseUrl } from "./presets.js";

const TYPES: Record<string, { assetType: "Image" | "Model" | "Audio"; mime: string }> = {
  png: { assetType: "Image", mime: "image/png" }, jpg: { assetType: "Image", mime: "image/jpeg" }, jpeg: { assetType: "Image", mime: "image/jpeg" },
  glb: { assetType: "Model", mime: "model/gltf-binary" }, fbx: { assetType: "Model", mime: "model/fbx" },
  mp3: { assetType: "Audio", mime: "audio/mpeg" }, ogg: { assetType: "Audio", mime: "audio/ogg" }, wav: { assetType: "Audio", mime: "audio/wav" },
};
const MAX_BYTES = 20 * 1024 * 1024;

export interface RobloxUpload {
  apiKey: string;
  creator: { userId?: string; groupId?: string };
  name: string;
  description: string;
  data: Uint8Array;
  format: string;
  baseUrl?: string;
  pollMs?: number;
}

export async function uploadToRoblox(u: RobloxUpload, signal?: AbortSignal): Promise<{ assetId: string; moderation?: string }> {
  const type = TYPES[u.format];
  if (!type) throw new Error(`Roblox does not accept .${u.format} files.`);
  if (u.data.length > MAX_BYTES) throw new Error("Roblox accepts files up to 20 MB.");
  const creator = u.creator.groupId ? { groupId: u.creator.groupId } : { userId: u.creator.userId };
  if (!/^\d{1,20}$/.test(creator.groupId ?? creator.userId ?? "")) throw new Error("Set your Roblox user or group id (digits) in Settings.");
  const base = checkBaseUrl(u.baseUrl ?? "https://apis.roblox.com");
  const auth = { headers: { "x-api-key": u.apiKey }, secrets: [u.apiKey] };

  const form = new FormData();
  form.set("request", JSON.stringify({ assetType: type.assetType, displayName: u.name.slice(0, 50) || "OpenForge asset", description: u.description.slice(0, 900), creationContext: { creator } }));
  form.set("fileContent", new Blob([new Uint8Array(u.data)], { type: type.mime }), `asset.${u.format}`);
  let op = await (await request(`${base}/assets/v1/assets`, { ...auth, method: "POST", body: form, timeoutMs: 120_000 }, signal)).json() as {
    path?: string; done?: boolean; status?: { message?: string }; response?: { assetId?: string; moderationResult?: { moderationState?: string } };
  };
  const id = op.path?.split("/").pop();
  for (let i = 0; !op.done; i++) {
    if (!id) throw new Error("Roblox did not return an operation id.");
    if (i >= 60) throw new Error(`Roblox is still processing the upload (operation ${id}). Check your inventory before retrying.`);
    await new Promise((r) => setTimeout(r, u.pollMs ?? 2000));
    op = await (await request(`${base}/assets/v1/operations/${encodeURIComponent(id)}`, auth, signal)).json() as typeof op;
  }
  if (!op.response?.assetId) throw new Error(`Roblox rejected the upload: ${op.status?.message ?? "no detail"}`);
  return { assetId: op.response.assetId, moderation: op.response.moderationResult?.moderationState };
}
