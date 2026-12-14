import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BridgeHub, BridgeServer, bridgeInfoFile, type OpRecord } from "@openforge/bridge";
import { EventLog } from "@openforge/core";
import type { StudioStatus } from "../shared/api.js";

/**
 * Write the approval-side rows of a Studio change into the log of the project that asked for it
 * (not whichever project is open). The gateway already wrote "requested" under the same operationId.
 */
export function studioAuditWriter(stateDir: string): (r: OpRecord) => void {
  const logs = new Map<string, EventLog>();
  return (r) => {
    if (r.level === "read" || r.state === "requested" || r.state === "executing" || r.state === "cancelled") return;
    const key = r.projectId && /^[0-9a-f-]{36}$/.test(r.projectId) ? r.projectId : "unscoped";
    let log = logs.get(key);
    if (!log) logs.set(key, (log = new EventLog(path.join(stateDir, `${key}.sqlite`))));
    log.record({ operationId: r.operationId ?? r.id, actor: r.requester, tool: `studio.${r.op}`, level: r.level, state: r.state, detail: r.error ?? r.summary });
  };
}

/** Hosts the Studio bridge inside the desktop app. Approval is only reachable through this object (IPC), never over HTTP. */
export class StudioHost {
  readonly hub: BridgeHub;
  private readonly server: BridgeServer;
  private port = 0;
  private error: string | undefined;

  constructor(private readonly o: { home: string; outDir: string; audit: (r: OpRecord) => void; onPending: (r: OpRecord) => void }) {
    this.hub = new BridgeHub({ audit: (r) => { o.audit(r); if (r.state === "requested" && r.level !== "read") o.onPending(r); } });
    this.server = new BridgeServer(this.hub, { infoFile: bridgeInfoFile(o.home) });
  }

  async start(): Promise<void> {
    try { this.port = (await this.server.start()).port; } catch (e) { this.error = e instanceof Error ? e.message : String(e); }
  }
  stop = () => this.server.stop();

  /** Studio loads local plugins from this folder. */
  private pluginDir = () => path.join(os.homedir(), process.platform === "win32" ? "AppData/Local/Roblox/Plugins" : "Documents/Roblox/Plugins");
  private bundledPlugin = () => path.join(this.o.outDir, "resources/plugin/OpenForge.rbxm").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  installedPluginPath = () => path.join(this.pluginDir(), "OpenForge.rbxm");

  status(): StudioStatus {
    let code = this.hub.pairingCode();
    if (Date.parse(code.expiresAt) < Date.now()) { this.hub.rotatePairingCode(); code = this.hub.pairingCode(); }
    return {
      port: this.port, error: this.error, pairingCode: code.code, codeExpiresAt: code.expiresAt,
      sessions: this.hub.listSessions().filter((s) => s.state === "connected"),
      ops: this.hub.list(60),
      pluginBundled: fs.existsSync(this.bundledPlugin()), pluginInstalled: fs.existsSync(this.installedPluginPath()), pluginPath: this.installedPluginPath(),
    };
  }
  /** Current source of the script a pending write targets, so the user can review a before/after. */
  async scriptSource(opId: string): Promise<string | null> {
    const op = this.hub.get(opId);
    if (!op || op.op !== "script.write") return null;
    const read = this.hub.submit({ op: "script.read", args: { path: (op.args as { path: string }).path }, requester: "desktop-user", sessionId: op.sessionId });
    const done = await this.hub.settle(read.id, 5000);
    return done.state === "executed" ? (done.result as { source: string }).source : null;
  }
  approve = (id: string) => void this.hub.approve(id);
  deny = (id: string) => void this.hub.deny(id);
  newCode = () => void this.hub.rotatePairingCode();

  /** Copy the bundled plugin into Studio's plugins folder. The caller confirms with the user first. */
  installPlugin(): string {
    if (!fs.existsSync(this.bundledPlugin())) throw new Error("This build does not include the plugin (Rojo was unavailable when it was built).");
    fs.mkdirSync(this.pluginDir(), { recursive: true });
    fs.copyFileSync(this.bundledPlugin(), this.installedPluginPath());
    return this.installedPluginPath();
  }
}
