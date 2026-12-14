import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AssetRecord, type ApprovalState, type AssetCategory } from "@openforge/shared-types";
import type { Project } from "@openforge/core";
import { OPENFORGE_DIR } from "@openforge/core";
import type { GeneratedFile } from "./provider.js";
import { inspectGlb } from "@openforge/model-tools";
import { readPngSize } from "./png.js";

const EXT_OK = new Set(["png", "jpg", "jpeg", "webp", "glb", "gltf", "obj", "fbx", "mp3", "ogg", "wav"]);

/** Project-scoped asset library backed by `.openforge/assets/<id>/asset.json`. */
export class AssetStore {
  constructor(private readonly project: Project) {}

  private dir(id: string): string {
    return path.join(this.project.root, OPENFORGE_DIR, "assets", id);
  }

  /** Validate and persist a generated file. Throws if the output is not what it claims to be. */
  add(file: GeneratedFile, meta: { provider: string; synthetic: boolean; prompt: string; profileVersion?: number; promptSent?: string; derivedFrom?: string; version?: number }): AssetRecord {
    if (!EXT_OK.has(file.format)) throw new Error(`Unsupported output format: ${file.format}`);
    if (file.data.length === 0) throw new Error("Provider returned an empty file.");
    let { width, height } = file;
    if (file.format === "png") {
      const size = readPngSize(file.data);
      if (!size) throw new Error("Provider output is not a valid PNG.");
      width = size.width; height = size.height;
    }
    let geometry: AssetRecord["geometry"];
    if (file.format === "glb") {
      const g = inspectGlb(file.data); // throws on an invalid GLB, which fails the job
      if (g.issues.some((i) => i.severity === "error")) throw new Error(`Invalid 3D output: ${g.issues.filter((i) => i.severity === "error").map((i) => i.message).join("; ")}`);
      geometry = { meshes: g.meshes, vertices: g.vertices, triangles: g.triangles, sizeMeters: g.sizeMeters, materials: g.materials.length, textures: g.textures.length, issues: g.issues };
    }
    const id = crypto.randomUUID();
    const rel = [OPENFORGE_DIR, "assets", id, `asset.${file.format}`].join("/");
    fs.mkdirSync(this.dir(id), { recursive: true });
    fs.writeFileSync(path.join(this.project.root, rel), file.data, { flag: "wx" });
    const record: AssetRecord = AssetRecord.parse({
      id, projectId: this.project.manifest.id, category: file.category, file: rel,
      format: file.format, sha256: crypto.createHash("sha256").update(file.data).digest("hex"),
      bytes: file.data.length, width, height,
      provider: meta.provider, model: file.model, synthetic: meta.synthetic, prompt: meta.prompt,
      version: meta.version ?? 1, derivedFrom: meta.derivedFrom, license: file.license, geometry, profileVersion: meta.profileVersion, promptSent: meta.promptSent, approval: "pending", tags: [], createdAt: new Date().toISOString(),
    });
    fs.writeFileSync(path.join(this.dir(id), "asset.json"), JSON.stringify(record, null, 2) + "\n");
    return record;
  }

  /** Store a processed version of an existing asset as a new record that points back at its parent. */
  addDerived(parent: AssetRecord, file: GeneratedFile, provider: string): AssetRecord {
    return this.add({ ...file, license: parent.license }, { provider, synthetic: parent.synthetic, prompt: parent.prompt, derivedFrom: parent.id, version: parent.version + 1, profileVersion: parent.profileVersion, promptSent: parent.promptSent });
  }

  /** Read a project file by its relative path (path-checked). */
  readProjectFile(rel: string): Uint8Array {
    return fs.readFileSync(this.project.resolve(rel));
  }

  /** Absolute path of an asset's file (inside the project). */
  filePath(record: AssetRecord): string {
    return path.join(this.project.root, record.file);
  }

  get(id: string): AssetRecord | undefined {
    if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
    const f = path.join(this.dir(id), "asset.json");
    return fs.existsSync(f) ? AssetRecord.parse(JSON.parse(fs.readFileSync(f, "utf8"))) : undefined;
  }

  list(): AssetRecord[] {
    const root = path.join(this.project.root, OPENFORGE_DIR, "assets");
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root).map((id) => this.get(id)).filter((a): a is AssetRecord => !!a)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Re-hash the file on disk. Used as the "verified" step after a write. */
  verify(record: AssetRecord): boolean {
    const f = path.join(this.project.root, record.file);
    return fs.existsSync(f) && crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex") === record.sha256;
  }

  private save(rec: AssetRecord): AssetRecord {
    fs.writeFileSync(path.join(this.dir(rec.id), "asset.json"), JSON.stringify(rec, null, 2) + "\n");
    return rec;
  }

  setTags(id: string, tags: string[]): AssetRecord {
    const rec = this.get(id);
    if (!rec) throw new Error(`Unknown asset: ${id}`);
    return this.save(AssetRecord.parse({ ...rec, tags: [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] }));
  }

  /** Bring an existing file into the library. An identical file already there is returned instead of copied. */
  importFile(data: Uint8Array, filename: string, opts: { tags?: string[]; licence?: string } = {}): { asset: AssetRecord; duplicate: boolean } {
    const format = path.extname(filename).slice(1).toLowerCase();
    const category: AssetCategory | undefined = /^(png|jpe?g|webp)$/.test(format) ? "image" : /^(glb|gltf|obj|fbx)$/.test(format) ? "model3d" : /^(mp3|ogg|wav)$/.test(format) ? "audio" : undefined;
    if (!category) throw new Error(`Unsupported file type: .${format}`);
    if (data.length > 100 * 1024 * 1024) throw new Error("File is larger than 100 MB.");
    const sha = crypto.createHash("sha256").update(data).digest("hex");
    const existing = this.list().find((x) => x.sha256 === sha);
    if (existing) return { asset: existing, duplicate: true };
    const asset = this.add(
      { data, format, model: "n/a", category, license: { name: opts.licence ?? "unspecified", notes: "Imported file: confirm you have the right to use it." } },
      { provider: "import", synthetic: false, prompt: path.basename(filename) },
    );
    return { asset: opts.tags?.length ? this.setTags(asset.id, opts.tags) : asset, duplicate: false };
  }

  /** Copy an asset and its metadata into `destDir`. Never overwrites: a numbered suffix is used instead. */
  exportTo(id: string, destDir: string): string {
    const rec = this.get(id);
    if (!rec) throw new Error(`Unknown asset: ${id}`);
    const base = rec.prompt.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[^A-Za-z0-9 _-]+/g, "").trim().slice(0, 40).replace(/ +/g, "-") || "asset";
    for (let i = 0; ; i++) {
      const stem = path.join(destDir, i ? `${base}-${i}` : base);
      const file = `${stem}.${rec.format}`, meta = `${stem}.openforge.json`;
      if (fs.existsSync(file) || fs.existsSync(meta)) continue;
      fs.copyFileSync(this.filePath(rec), file, fs.constants.COPYFILE_EXCL);
      fs.writeFileSync(meta, JSON.stringify(rec, null, 2) + "\n", { flag: "wx" });
      return file;
    }
  }

  setRobloxAssetId(id: string, robloxAssetId: string): AssetRecord {
    const rec = this.get(id);
    if (!rec) throw new Error(`Unknown asset: ${id}`);
    return this.save(AssetRecord.parse({ ...rec, robloxAssetId }));
  }

  setApproval(id: string, approval: ApprovalState): AssetRecord {
    const rec = this.get(id);
    if (!rec) throw new Error(`Unknown asset: ${id}`);
    return this.save({ ...rec, approval });
  }
}
