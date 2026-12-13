import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const CANDIDATES = [process.env.OPENFORGE_BLENDER, "/Applications/Blender.app/Contents/MacOS/Blender", "/usr/bin/blender", "/usr/local/bin/blender", "C:\\Program Files\\Blender Foundation\\Blender\\blender.exe"];

/** Files inside app.asar cannot be read by external tools; use the unpacked copy when packaged. */
function unpackedPath(p: string): string {
  const alt = p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  return alt !== p && fs.existsSync(alt) ? alt : p;
}

export function findBlender(): string | null {
  return CANDIDATES.find((c): c is string => !!c && fs.existsSync(c)) ?? null;
}

export interface CleanupReport { blender: string; meshes: number; trianglesBefore: number; trianglesAfter: number }

/**
 * Optional Blender cleanup (merge doubles, recalc normals, decimate to a target). Runs Blender
 * headless with a script shipped in this package; never required for core operation.
 */
export async function blenderCleanup(glb: Uint8Array, opts: { targetTriangles?: number; blender?: string; timeoutMs?: number } = {}): Promise<{ glb: Buffer; report: CleanupReport }> {
  const exe = opts.blender ?? findBlender();
  if (!exe) throw new Error("Blender not found. Install Blender or set OPENFORGE_BLENDER to its executable.");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openforge-blender-"));
  try {
    const input = path.join(dir, "in.glb");
    const output = path.join(dir, "out.glb");
    fs.writeFileSync(input, glb);
    const script = unpackedPath(fileURLToPath(new URL("../assets/blender_cleanup.py", import.meta.url)));
    const { stdout } = await exec(exe, ["-b", "--factory-startup", "--python", script, "--", input, output, String(opts.targetTriangles ?? 0)], { timeout: opts.timeoutMs ?? 120_000, maxBuffer: 32e6 });
    const line = stdout.split("\n").find((l) => l.startsWith("OPENFORGE_REPORT "));
    if (!line || !fs.existsSync(output)) throw new Error("Blender did not produce an output file.");
    return { glb: fs.readFileSync(output), report: JSON.parse(line.slice("OPENFORGE_REPORT ".length)) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
