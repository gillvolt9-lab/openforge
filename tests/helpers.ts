import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function tmpDir(prefix = "openforge-test-"): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}
