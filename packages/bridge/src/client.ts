import fs from "node:fs";
import path from "node:path";
import type { OpRecord, SessionView } from "./hub.js";
import { BridgeError } from "./protocol.js";

export interface BridgeLocator { port: number; agentToken: string; pid?: number }

/** Where the desktop app advertises the running bridge (mode 600, deleted on quit). */
export const bridgeInfoFile = (home: string) => path.join(home, "bridge.json");

export function locateBridge(home: string): BridgeLocator | null {
  try {
    const info = JSON.parse(fs.readFileSync(bridgeInfoFile(home), "utf8")) as BridgeLocator;
    if (info.pid) { try { process.kill(info.pid, 0); } catch { return null; } } // stale file from a crashed app
    return info;
  } catch { return null; }
}

/** Gateway-side client for the desktop bridge. Never exposes the agent token to callers. */
export class BridgeClient {
  constructor(private readonly home: string) {}

  private async call<T>(method: string, route: string, body?: unknown, timeoutMs = 70_000): Promise<T> {
    const loc = locateBridge(this.home);
    if (!loc) throw new BridgeError("unavailable", "OpenForge Desktop is not running, so the Studio bridge is unavailable. Start OpenForge Desktop and connect the plugin.");
    let res: Response;
    try {
      res = await fetch(`http://127.0.0.1:${loc.port}${route}`, { method, headers: { authorization: `Bearer ${loc.agentToken}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new BridgeError("unavailable", `Could not reach the OpenForge bridge: ${e instanceof Error ? e.message : String(e)}`);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    if (!res.ok) throw new BridgeError((json.error?.code as BridgeError["code"]) ?? "plugin_error", json.error?.message ?? `Bridge returned HTTP ${res.status}`);
    return json as T;
  }

  sessions = () => this.call<{ sessions: SessionView[] }>("GET", "/v1/agent/sessions").then((r) => r.sessions);
  request = (op: string, args: unknown, o: { requester: string; sessionId?: string; waitMs?: number; projectId?: string; operationId?: string }) => this.call<OpRecord>("POST", "/v1/agent/request", { op, args, ...o });
  status = (id: string, waitMs = 0) => this.call<OpRecord>("GET", `/v1/agent/requests/${id}?waitMs=${waitMs}`);
  cancel = (id: string) => this.call<OpRecord>("DELETE", `/v1/agent/requests/${id}`);
}
