/**
 * One-click registration of the OpenForge MCP gateway with coding agents. It only ever adds or
 * replaces the "openforge" entry, adds Roblox's own Studio MCP when that name is free, and backs
 * up a config file before changing it. Nothing here reads or returns other entries.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export const CLIENTS = ["claude-code", "claude-desktop", "codex"] as const;
export type ClientId = (typeof CLIENTS)[number];
const LABEL: Record<ClientId, string> = { "claude-code": "Claude Code", "claude-desktop": "Claude Desktop", codex: "Codex" };

export interface Server { command: string; args: string[]; env?: Record<string, string> }
export interface ClientStatus { id: ClientId; label: string; available: boolean; connected: boolean; detail: string }

export interface ConnectEnv {
  home?: string;
  platform?: NodeJS.Platform;
  /** Extra directories searched for the `claude` and `codex` commands. */
  path?: string;
}

export const STUDIO_MCP = "/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP";

/** Where CLIs live: a GUI app's PATH is minimal, so the usual install folders are searched too. */
function searchPath(env: ConnectEnv): string[] {
  const home = env.home ?? os.homedir();
  const nvm = path.join(home, ".nvm", "versions", "node");
  const versions = fs.existsSync(nvm) ? fs.readdirSync(nvm).sort().reverse().map((v) => path.join(nvm, v, "bin")) : [];
  return [...(env.path ?? process.env.PATH ?? "").split(path.delimiter), path.join(home, ".local", "bin"), path.join(home, ".claude", "local"), "/opt/homebrew/bin", "/usr/local/bin", ...versions, path.join(home, ".npm-global", "bin"), path.join(home, ".bun", "bin")].filter(Boolean);
}
function findCli(name: string, env: ConnectEnv): string | undefined {
  const names = (env.platform ?? process.platform) === "win32" ? [`${name}.cmd`, `${name}.exe`] : [name];
  for (const dir of searchPath(env)) for (const n of names) if (fs.existsSync(path.join(dir, n))) return path.join(dir, n);
  return undefined;
}

async function run(cli: string, args: string[], env: ConnectEnv): Promise<{ ok: boolean; out: string }> {
  const vars = { ...process.env, PATH: [path.dirname(cli), ...searchPath(env)].join(path.delimiter), ...(env.home ? { HOME: env.home } : {}) };
  delete (vars as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  try {
    const r = await exec(cli, args, { env: vars, timeout: 30_000, shell: cli.endsWith(".cmd") });
    return { ok: true, out: r.stdout + r.stderr };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    return { ok: false, out: `${err.stderr ?? ""}${err.stdout ?? ""}`.trim() || err.message };
  }
}

export function desktopConfigPath(env: ConnectEnv = {}): string {
  const home = env.home ?? os.homedir(), platform = env.platform ?? process.platform;
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (platform === "win32") return path.join(home, "AppData", "Roaming", "Claude", "claude_desktop_config.json");
  return path.join(home, ".config", "Claude", "claude_desktop_config.json");
}

function readDesktop(file: string): { mcpServers?: Record<string, Server> } & Record<string, unknown> {
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Claude Desktop's config file is not a JSON object; it was left untouched.");
  return parsed;
}

function writeDesktop(file: string, config: object): string | null {
  const backup = fs.existsSync(file) ? `${file}.openforge-backup` : null;
  if (backup) fs.copyFileSync(file, backup);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
  return backup;
}

export async function connectionStatus(server: Server, env: ConnectEnv = {}): Promise<ClientStatus[]> {
  const matches = (text: string) => server.args.every((a) => text.includes(a));
  return Promise.all(CLIENTS.map(async (id): Promise<ClientStatus> => {
    const base = { id, label: LABEL[id] };
    if (id === "claude-desktop") {
      const file = desktopConfigPath(env);
      if (!fs.existsSync(path.dirname(file))) return { ...base, available: false, connected: false, detail: "Claude Desktop is not installed." };
      try {
        const entry = readDesktop(file).mcpServers?.openforge;
        const connected = !!entry && entry.command === server.command && matches(JSON.stringify(entry.args));
        return { ...base, available: true, connected, detail: entry && !connected ? "An older OpenForge entry is there; connect again to update it." : connected ? "Restart Claude Desktop to load it." : "Not connected." };
      } catch (e) { return { ...base, available: false, connected: false, detail: (e as Error).message }; }
    }
    const cli = findCli(id === "codex" ? "codex" : "claude", env);
    if (!cli) return { ...base, available: false, connected: false, detail: `The ${id === "codex" ? "codex" : "claude"} command was not found.` };
    const got = await run(cli, ["mcp", "get", "openforge"], env);
    const connected = got.ok && matches(got.out);
    return { ...base, available: true, connected, detail: got.ok && !connected ? "An older OpenForge entry is there; connect again to update it." : connected ? "Ready in your next session." : "Not connected." };
  }));
}

/** Plain description of what connecting will change, for the confirmation dialog. */
export function connectPlan(id: ClientId, env: ConnectEnv = {}): string {
  const studio = fs.existsSync(STUDIO_MCP) ? " and Roblox's own Studio server (Roblox_Studio), if that name is not already used" : "";
  if (id === "claude-desktop") return `Adds the "openforge" server${studio} to ${desktopConfigPath(env)}. A backup is written first and your other servers are kept.`;
  return `Runs "${id === "codex" ? "codex" : "claude"} mcp add" to register the "openforge" server${studio} for your user account.`;
}

export async function connect(id: ClientId, server: Server, env: ConnectEnv = {}): Promise<string> {
  const studio: Server | undefined = fs.existsSync(STUDIO_MCP) ? { command: STUDIO_MCP, args: [] } : undefined;
  if (id === "claude-desktop") {
    const file = desktopConfigPath(env);
    const config = readDesktop(file);
    const servers: Record<string, Server> = { ...(config.mcpServers ?? {}), openforge: server };
    const addStudio = studio && !servers.Roblox_Studio;
    const backup = writeDesktop(file, { ...config, mcpServers: addStudio ? { ...servers, Roblox_Studio: studio } : servers });
    return `Connected. Quit and reopen Claude Desktop.${addStudio ? " Roblox Studio's server was added too." : ""}${backup ? ` Previous config saved as ${path.basename(backup)}.` : ""}`;
  }
  const name = id === "codex" ? "codex" : "claude";
  const cli = findCli(name, env);
  if (!cli) throw new Error(`The ${name} command was not found.`);
  const add = (label: string, s: Server) => {
    const vars = Object.entries(s.env ?? {}).flatMap(([k, v]) => [id === "codex" ? "--env" : "-e", `${k}=${v}`]);
    // claude's -e takes several values, so the name has to come before it
    const head = id === "codex" ? ["mcp", "add", label, ...vars] : ["mcp", "add", "--scope", "user", label, ...vars];
    return run(cli, [...head, "--", s.command, ...s.args], env);
  };
  await run(cli, id === "codex" ? ["mcp", "remove", "openforge"] : ["mcp", "remove", "--scope", "user", "openforge"], env);
  const added = await add("openforge", server);
  if (!added.ok) throw new Error(`${name} mcp add failed: ${added.out.split("\n")[0]}`);
  let extra = "";
  if (studio && !(await run(cli, ["mcp", "get", "Roblox_Studio"], env)).ok && (await add("Roblox_Studio", studio)).ok) extra = " Roblox Studio's server was added too.";
  return `Connected. Start a new ${LABEL[id]} session to use it.${extra}`;
}

export async function disconnect(id: ClientId, env: ConnectEnv = {}): Promise<string> {
  if (id === "claude-desktop") {
    const file = desktopConfigPath(env);
    const config = readDesktop(file);
    const { openforge: _gone, ...rest } = config.mcpServers ?? {};
    writeDesktop(file, { ...config, mcpServers: rest });
    return "Removed OpenForge from Claude Desktop.";
  }
  const name = id === "codex" ? "codex" : "claude";
  const cli = findCli(name, env);
  if (!cli) throw new Error(`The ${name} command was not found.`);
  const r = await run(cli, id === "codex" ? ["mcp", "remove", "openforge"] : ["mcp", "remove", "--scope", "user", "openforge"], env);
  if (!r.ok) throw new Error(r.out.split("\n")[0]);
  return `Removed OpenForge from ${LABEL[id]}.`;
}
