import fs from "node:fs";
import path from "node:path";

export class PathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathError";
  }
}

/** Files an agent may never read through project tools (secrets, VCS internals). */
const DENIED_SEGMENTS = new Set([".git", ".ssh"]);
const DENIED_NAME = /^(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_rsa.*|credentials.*)$/i;

export function isDeniedPath(rel: string): boolean {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (parts.some((p) => DENIED_SEGMENTS.has(p))) return true;
  if (parts[0] === ".openforge" && parts[1] === "secrets") return true;
  const base = parts[parts.length - 1] ?? "";
  return DENIED_NAME.test(base) && base !== ".env.example";
}

/** Paths returned to agents and stored in records always use "/", on every OS. */
export const toPosix = (p: string) => p.split(path.sep).join("/");

/**
 * Resolve a project-relative path to an absolute path that is guaranteed to
 * stay inside `root`, including after symlink resolution.
 * Rejects absolute paths, `..` traversal, NUL bytes and denied files.
 */
export function resolveInside(root: string, rel: string): string {
  if (rel.includes("\0")) throw new PathError("Path contains a NUL byte.");
  if (path.isAbsolute(rel)) throw new PathError("Absolute paths are not allowed; use a project-relative path.");
  const realRoot = fs.realpathSync(root);
  const lexical = path.resolve(realRoot, rel);
  if (lexical !== realRoot && !lexical.startsWith(realRoot + path.sep)) {
    throw new PathError("Path escapes the project root.");
  }
  if (isDeniedPath(path.relative(realRoot, lexical))) throw new PathError("Access to this path is denied by policy.");
  if (fs.existsSync(lexical)) {
    const real = fs.realpathSync(lexical);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      throw new PathError("Path resolves (via symlink) outside the project root.");
    }
    if (isDeniedPath(path.relative(realRoot, real))) throw new PathError("Access to this path is denied by policy.");
    return real;
  }
  return lexical;
}
