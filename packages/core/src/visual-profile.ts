import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { VisualProfileData, VisualProfileEdit, type VisualReference } from "@openforge/shared-types";
import { OPENFORGE_DIR, type Project } from "./project.js";

const DIR = "visual-profile";
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const STOP = new Set(["a", "an", "the", "for", "of", "and", "to", "in", "with", "new", "icon", "image", "make", "create"]);

export interface Retrieval {
  profileVersion: number;
  brief: string;
  negative: string;
  references: Array<Pick<VisualReference, "id" | "file" | "kind" | "tags" | "note"> & { score: number }>;
}

const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));

/**
 * Persistent, versioned, project-scoped visual identity (`.openforge/visual-profile/`).
 * Bound to one Project: there is no API to read another project's profile or references.
 */
export class VisualProfile {
  private readonly dir: string;

  constructor(private readonly project: Project) {
    this.dir = path.join(project.root, OPENFORGE_DIR, DIR);
  }

  private file = () => path.join(this.dir, "profile.json");

  get(): VisualProfileData {
    if (!fs.existsSync(this.file())) {
      return VisualProfileData.parse({ schemaVersion: 1, version: 1, updatedAt: new Date(0).toISOString() });
    }
    return VisualProfileData.parse(JSON.parse(fs.readFileSync(this.file(), "utf8")));
  }

  private save(next: VisualProfileData): VisualProfileData {
    fs.mkdirSync(path.join(this.dir, "history"), { recursive: true });
    if (fs.existsSync(this.file())) {
      const prev = this.get();
      fs.writeFileSync(path.join(this.dir, "history", `v${prev.version}.json`), JSON.stringify(prev, null, 2) + "\n");
    }
    fs.writeFileSync(this.file(), JSON.stringify(next, null, 2) + "\n");
    return next;
  }

  /** Apply an edit; every change bumps the version and snapshots the previous one. */
  update(edit: unknown): VisualProfileData {
    const e = VisualProfileEdit.parse(edit);
    const cur = this.get();
    const exists = fs.existsSync(this.file());
    return this.save(VisualProfileData.parse({ ...cur, ...e, version: exists ? cur.version + 1 : 1, updatedAt: new Date().toISOString() }));
  }

  addReference(input: { data: Uint8Array; ext: string; kind: VisualReference["kind"]; tags: string[]; note?: string }): VisualReference {
    const ext = input.ext.toLowerCase().startsWith(".") ? input.ext.toLowerCase() : `.${input.ext.toLowerCase()}`;
    if (!IMAGE_EXT.has(ext)) throw new Error(`Unsupported reference type ${ext}; use png/jpg/webp.`);
    if (input.data.length === 0 || input.data.length > 20 * 1024 * 1024) throw new Error("Reference must be 1 byte to 20 MB.");
    const sha256 = crypto.createHash("sha256").update(input.data).digest("hex");
    const cur = this.get();
    const dup = cur.references.find((r) => r.sha256 === sha256);
    if (dup) return dup;
    const id = crypto.randomUUID();
    const rel = path.join(OPENFORGE_DIR, DIR, "references", `${id}${ext}`);
    fs.mkdirSync(path.join(this.project.root, OPENFORGE_DIR, DIR, "references"), { recursive: true });
    fs.writeFileSync(path.join(this.project.root, rel), input.data, { flag: "wx" });
    const ref: VisualReference = { id, file: rel.split(path.sep).join("/"), kind: input.kind, tags: input.tags.map((t) => t.toLowerCase()), note: input.note ?? "", sha256, addedAt: new Date().toISOString() };
    this.save(VisualProfileData.parse({ ...cur, references: [...cur.references, ref], version: fs.existsSync(this.file()) ? cur.version + 1 : 1, updatedAt: ref.addedAt }));
    return ref;
  }

  /** Copy an image that already lives inside this project (path validated) as a reference. */
  addReferenceFromProjectFile(rel: string, kind: VisualReference["kind"], tags: string[], note?: string): VisualReference {
    const abs = this.project.resolve(rel);
    return this.addReference({ data: fs.readFileSync(abs), ext: path.extname(abs), kind, tags, note });
  }

  removeReference(id: string): void {
    const cur = this.get();
    const ref = cur.references.find((r) => r.id === id);
    if (!ref) throw new Error(`Unknown reference: ${id}`);
    this.save(VisualProfileData.parse({ ...cur, references: cur.references.filter((r) => r.id !== id), version: cur.version + 1, updatedAt: new Date().toISOString() }));
    fs.rmSync(path.join(this.project.root, ref.file), { force: true });
  }

  /** Select references and compose a style brief relevant to a request. */
  retrieve(request: string, opts: { limit?: number; kinds?: VisualReference["kind"][] } = {}): Retrieval {
    const p = this.get();
    const want = new Set(tokens(request));
    const ranked = p.references
      .filter((r) => !opts.kinds || opts.kinds.includes(r.kind))
      .map((r) => ({ r, score: r.tags.filter((t) => want.has(t)).length + tokens(r.note).filter((t) => want.has(t)).length * 0.5 + (r.tags.length === 0 ? 0.1 : 0) }))
      .sort((a, b) => b.score - a.score || a.r.addedAt.localeCompare(b.r.addedAt))
      .slice(0, opts.limit ?? 4);
    const lines: string[] = [];
    if (p.summary) lines.push(p.summary);
    if (p.palette.length) lines.push(`Palette: ${p.palette.map((c) => `${c.name} ${c.hex}${c.role ? ` (${c.role})` : ""}`).join(", ")}.`);
    if (p.typography.headings || p.typography.body) lines.push(`Typography: headings ${p.typography.headings || "n/a"}, body ${p.typography.body || "n/a"}.`);
    if (p.uiRules.length) lines.push(`UI rules: ${p.uiRules.join("; ")}.`);
    if (p.materialConventions.length) lines.push(`Materials: ${p.materialConventions.join("; ")}.`);
    if (p.buildingStyles.length) lines.push(`Buildings: ${p.buildingStyles.join("; ")}.`);
    return {
      profileVersion: p.version,
      brief: lines.join(" "),
      negative: p.negativeConstraints.join(", "),
      references: ranked.map(({ r, score }) => ({ id: r.id, file: r.file, kind: r.kind, tags: r.tags, note: r.note, score })),
    };
  }
}
