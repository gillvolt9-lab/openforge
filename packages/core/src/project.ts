import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ProjectManifest } from "@openforge/shared-types";
import { resolveInside, PathError, isDeniedPath, toPosix } from "./paths.js";

export const OPENFORGE_DIR = ".openforge";

export interface FileEntry {
  path: string;
  type: "file" | "dir";
  bytes?: number;
}

/** One approved project. Every filesystem access goes through resolveInside. */
export class Project {
  readonly root: string;
  readonly manifest: ProjectManifest;

  private constructor(root: string, manifest: ProjectManifest) {
    this.root = root;
    this.manifest = manifest;
  }

  /** Open a project; with `init` create `.openforge/` if it does not exist yet. */
  static open(root: string, opts: { init?: boolean; name?: string } = {}): Project {
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new PathError(`Project root does not exist or is not a directory: ${root}`);
    }
    const realRoot = fs.realpathSync(root);
    const manifestPath = path.join(realRoot, OPENFORGE_DIR, "project.json");
    if (!fs.existsSync(manifestPath)) {
      if (!opts.init) throw new PathError(`Not an OpenForge project (missing ${OPENFORGE_DIR}/project.json). Initialise it first.`);
      const manifest: ProjectManifest = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        name: opts.name ?? path.basename(realRoot),
        platform: "roblox",
        createdAt: new Date().toISOString(),
      };
      fs.mkdirSync(path.join(realRoot, OPENFORGE_DIR, "assets"), { recursive: true });
      fs.mkdirSync(path.join(realRoot, OPENFORGE_DIR, "visual-profile"), { recursive: true });
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
      const rules = path.join(realRoot, OPENFORGE_DIR, "rules.md");
      if (!fs.existsSync(rules)) {
        fs.writeFileSync(rules, "# Project rules\n\nCoding conventions and quality rules for agents working on this project.\n");
      }
    }
    const parsed = ProjectManifest.parse(JSON.parse(fs.readFileSync(manifestPath, "utf8")));
    return new Project(realRoot, parsed);
  }

  resolve(rel: string): string {
    return resolveInside(this.root, rel);
  }

  /** Validate a project-relative path and return its normalised, root-relative form. */
  relativeSafe(rel: string): string {
    return toPosix(path.relative(this.root, resolveInside(this.root, rel)));
  }

  listFiles(rel = ".", opts: { maxEntries?: number } = {}): { entries: FileEntry[]; truncated: boolean } {
    const max = opts.maxEntries ?? 500;
    const dir = this.resolve(rel);
    if (!fs.statSync(dir).isDirectory()) throw new PathError("Not a directory.");
    const entries: FileEntry[] = [];
    let truncated = false;
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relPath = toPosix(path.relative(this.root, path.join(dir, d.name)));
      if (isDeniedPath(relPath) || d.name === "node_modules") continue;
      if (entries.length >= max) { truncated = true; break; }
      if (d.isDirectory()) entries.push({ path: relPath, type: "dir" });
      else if (d.isFile()) entries.push({ path: relPath, type: "file", bytes: fs.statSync(path.join(dir, d.name)).size });
    }
    return { entries, truncated };
  }

  readFile(rel: string, opts: { maxBytes?: number } = {}): { content: string; bytes: number; truncated: boolean } {
    const max = opts.maxBytes ?? 256 * 1024;
    const file = this.resolve(rel);
    const st = fs.statSync(file);
    if (!st.isFile()) throw new PathError("Not a regular file.");
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(Math.min(st.size, max));
      fs.readSync(fd, buf, 0, buf.length, 0);
      if (buf.includes(0)) throw new PathError("Binary file; refusing to return as text.");
      return { content: buf.toString("utf8"), bytes: st.size, truncated: st.size > max };
    } finally {
      fs.closeSync(fd);
    }
  }
}
