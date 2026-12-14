import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const SERVICE = "openforge";
// No whitespace, quotes or backslashes: the value goes into a `security -i` command line.
const KEY_OK = /^[A-Za-z0-9._\-:+/=~]{8,300}$/;

export interface CredentialStore {
  readonly name: string;
  get(account: string): Promise<string | undefined>;
  set?(account: string, secret: string): Promise<void>;
  delete?(account: string): Promise<void>;
}

/** Reads OPENFORGE_KEY_<ACCOUNT> from the environment (read-only; for CI and headless use). */
export class EnvCredentialStore implements CredentialStore {
  readonly name = "environment";
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}
  async get(account: string) {
    return this.env[`OPENFORGE_KEY_${account.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`] || undefined;
  }
}

/**
 * macOS Keychain via the `security` CLI. Secrets are written through `security -i` on stdin so
 * they never appear in a process argument list.
 */
export class MacKeychainStore implements CredentialStore {
  readonly name = "macOS Keychain";
  static available() { return process.platform === "darwin"; }
  async get(account: string) {
    try {
      const r = await exec("/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { timeout: 10_000 });
      return r.stdout.replace(/\n$/, "") || undefined;
    } catch { return undefined; }
  }
  async set(account: string, secret: string) {
    if (!KEY_OK.test(secret)) throw new Error("Secret contains characters this store cannot pass safely; paste a plain API key.");
    if (!/^[a-z0-9_-]{1,40}$/.test(account)) throw new Error("Invalid account name.");
    await new Promise<void>((resolve, reject) => {
      const p = spawn("/usr/bin/security", ["-i"], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("close", (code) => (code === 0 && !err ? resolve() : reject(new Error("Keychain write failed."))));
      p.stdin.end(`add-generic-password -U -s ${SERVICE} -a ${account} -w ${secret}\n`);
    });
  }
  async delete(account: string) {
    await exec("/usr/bin/security", ["delete-generic-password", "-s", SERVICE, "-a", account]).catch(() => undefined);
  }
}

/** Tries each store in order. Writes go to the first store that supports them. */
export class CompositeCredentialStore implements CredentialStore {
  readonly name: string;
  constructor(private readonly stores: CredentialStore[]) { this.name = stores.map((s) => s.name).join(" → "); }
  async get(account: string) {
    for (const s of this.stores) { const v = await s.get(account); if (v) return v; }
    return undefined;
  }
  async set(account: string, secret: string) {
    const s = this.stores.find((x) => x.set);
    if (!s?.set) throw new Error("No writable credential store on this platform; set OPENFORGE_KEY_<PROVIDER> in the environment instead.");
    await s.set(account, secret);
  }
  async delete(account: string) { for (const s of this.stores) await s.delete?.(account); }
}

export function defaultCredentialStore(): CredentialStore {
  return new CompositeCredentialStore([...(MacKeychainStore.available() ? [new MacKeychainStore()] : []), new EnvCredentialStore()]);
}
