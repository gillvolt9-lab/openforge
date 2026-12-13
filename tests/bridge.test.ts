// NOTE: the Studio side in this file is a FAKE plugin (an in-memory DataModel speaking the real
// wire protocol). These tests verify the hub/server/approval logic. They are MOCKED with respect to
// Roblox itself; see tests/studio-plugin.test.ts for the real plugin code.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BridgeClient, BridgeError, BridgeHub, BridgeServer, bridgeInfoFile, fnv1a, locateBridge, OPS } from "@openforge/bridge";
import { tmpDir } from "./helpers.js";

type Node = { className: string; name: string; props: Record<string, any>; source?: string };
class FakePlugin {
  tree = new Map<string, Node>([["Workspace", { className: "Workspace", name: "Workspace", props: {} }]]);
  token = ""; running = false; received: string[] = []; lie = false; silent = false;
  constructor(readonly base: string) {}
  async post(p: string, body: unknown, auth = true) {
    const r = await fetch(this.base + p, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${this.token}` } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
  }
  async pair(code: string) {
    const r = await this.post("/v1/pair", { code, pluginVersion: "0.0-test", studio: { placeName: "Fixture", mode: "Edit" } }, false);
    if (r.status === 200) this.token = r.json.token;
    return r;
  }
  start() { this.running = true; void (async () => {
    while (this.running) {
      const r = await fetch(`${this.base}/v1/poll?wait=1`, { headers: { authorization: `Bearer ${this.token}` } }).catch(() => undefined);
      if (!r || r.status !== 200) { if (r?.status === 401) return; continue; }
      const { command } = (await r.json()) as any;
      this.received.push(command.op);
      if (this.silent) continue;
      await this.post("/v1/result", { id: command.id, ...this.exec(command.op, command.args) });
    }
  })(); }
  stop() { this.running = false; }
  private exec(op: string, a: any): any {
    const miss = { ok: false, error: { code: "not_found", message: `No instance at ${a.path}` } };
    switch (op) {
      case "instance.create": { const p = a.parentPath === "game" ? "" : a.parentPath; const key = p ? `${p}/${a.name}` : a.name; this.tree.set(key, { className: a.className, name: a.name, props: { ...a.properties } }); return { ok: true, result: { path: key } }; }
      case "instance.get": { const n = this.tree.get(a.path); if (!n || (this.lie && op === "instance.get" && a.properties === undefined && n.className === "Part")) return miss; return { ok: true, result: { path: a.path, className: n.className, name: n.name, properties: this.lie ? {} : Object.fromEntries(Object.entries(n.props).filter(([k]) => !a.properties || a.properties.includes(k))) } }; }
      case "instance.setProperties": { const n = this.tree.get(a.path); if (!n) return miss; Object.assign(n.props, a.properties); return { ok: true, result: {} }; }
      case "instance.rename": { const n = this.tree.get(a.path); if (!n) return miss; this.tree.delete(a.path); const parent = a.path.includes("/") ? a.path.slice(0, a.path.lastIndexOf("/") + 1) : ""; n.name = a.newName; this.tree.set(parent + a.newName, n); return { ok: true, result: {} }; }
      case "instance.delete": this.tree.delete(a.path); return { ok: true, result: {} };
      case "script.write": { const n = this.tree.get(a.path); if (!n) return miss; if (a.expectedHash && fnv1a(n.source ?? "") !== a.expectedHash) return { ok: false, error: { code: "conflict", message: "Script changed in Studio since it was read." } }; n.source = a.source; return { ok: true, result: {} }; }
      case "script.read": { const n = this.tree.get(a.path); if (!n) return miss; return { ok: true, result: { path: a.path, source: n.source ?? "", hash: fnv1a(n.source ?? "") } }; }
      case "explorer.list": return { ok: true, result: { path: a.path, children: [...this.tree.keys()] } };
      default: return { ok: true, result: {} };
    }
  }
}

let cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const c of cleanup.reverse()) await c(); cleanup = []; });

async function setup(hubOpts = {}) {
  const home = tmpDir("of-bridge-");
  const hub = new BridgeHub(hubOpts);
  const server = new BridgeServer(hub, { preferredPort: 0, infoFile: bridgeInfoFile(home) });
  const info = await server.start();
  cleanup.push(() => server.stop());
  const base = `http://127.0.0.1:${info.port}`;
  const plugin = new FakePlugin(base);
  cleanup.push(() => plugin.stop());
  const client = new BridgeClient(home);
  return { home, hub, server, info, base, plugin, client };
}
async function paired(hubOpts = {}) { const s = await setup(hubOpts); const r = await s.plugin.pair(s.hub.pairingCode().code); expect(r.status).toBe(200); s.plugin.start(); return s; }

describe("pairing and transport security", () => {
  it("pairs with the code, rejects wrong codes, and locks out brute force", async () => {
    const { plugin, hub } = await setup();
    expect((await plugin.pair("WRONGCODE")).status).toBe(403);
    expect((await plugin.pair(hub.pairingCode().code)).status).toBe(200);
    const s2 = await setup();
    for (let i = 0; i < 5; i++) await s2.plugin.pair("NOPE" + i);
    expect((await s2.plugin.pair(s2.hub.pairingCode().code)).status).toBe(403); // locked out even with the right code
  });
  it("expires pairing codes", async () => {
    const { plugin, hub } = await setup({ pairingTtlMs: 1 });
    await new Promise((r) => setTimeout(r, 10));
    expect((await plugin.pair(hub.pairingCode().code)).status).toBe(403);
  });
  it("requires credentials on every non-pairing route and keeps the two audiences separate", async () => {
    const { base, info, plugin, hub } = await setup();
    expect((await fetch(`${base}/v1/poll`)).status).toBe(401);
    expect((await fetch(`${base}/v1/agent/sessions`)).status).toBe(401);
    await plugin.pair(hub.pairingCode().code);
    expect((await fetch(`${base}/v1/agent/sessions`, { headers: { authorization: `Bearer ${plugin.token}` } })).status).toBe(401); // plugin token is not an agent token
    expect((await fetch(`${base}/v1/poll?wait=0`, { headers: { authorization: `Bearer ${info.agentToken}` } })).status).toBe(401); // agent token is not a plugin token
    expect((await fetch(`${base}/v1/agent/sessions`, { headers: { authorization: `Bearer ${info.agentToken}` } })).status).toBe(200);
  });
  it("refuses browser requests and foreign Host headers", async () => {
    const { base, info } = await setup();
    expect((await fetch(`${base}/v1/health`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    const port = new URL(base).port;
    const status = await new Promise<number>((resolve) => { const r = http.request({ host: "127.0.0.1", port, path: "/v1/health", headers: { host: "evil.example" } }, (res) => resolve(res.statusCode!)); r.end(); });
    expect(status).toBe(403);
    expect(new URL(base).hostname).toBe("127.0.0.1");
    void info;
  });
  it("advertises the bridge in a private file that disappears on stop", async () => {
    const { home, server } = await setup();
    const f = bridgeInfoFile(home);
    if (process.platform !== "win32") expect(fs.statSync(f).mode & 0o777).toBe(0o600);
    expect(locateBridge(home)?.port).toBeGreaterThan(0);
    await server.stop();
    expect(locateBridge(home)).toBeNull();
    fs.writeFileSync(f, JSON.stringify({ port: 1, agentToken: "x", pid: 999999 }));
    expect(locateBridge(home)).toBeNull(); // stale pid from a crashed app
  });
});

describe("operations", () => {
  it("runs read operations immediately through the agent API", async () => {
    const { client, plugin } = await paired();
    const rec = await client.request("explorer.list", { path: "game" }, { requester: "claude-code" });
    expect(rec.state).toBe("executed");
    expect((rec.result as any).children).toContain("Workspace");
    expect(plugin.received).toEqual(["explorer.list"]);
  });
  it("holds modify operations for human approval, executes after approve(), and verifies by reading back", async () => {
    const { client, hub, plugin } = await paired();
    const rec = await client.request("instance.create", { parentPath: "Workspace", className: "Part", name: "Door", properties: { Anchored: true } }, { requester: "codex", waitMs: 50 });
    expect(rec.state).toBe("requested");
    expect(plugin.received).toEqual([]); // nothing reached Studio yet
    hub.approve(rec.id);
    const done = await client.status(rec.id, 5000);
    expect(done).toMatchObject({ state: "verified", verified: true, requester: "codex" });
    expect(plugin.received).toEqual(["instance.create", "instance.get"]);
  });
  it("never reaches Studio when the user denies", async () => {
    const { client, hub, plugin } = await paired();
    const rec = await client.request("instance.setProperties", { path: "Workspace", properties: { Name: "x" } }, { requester: "a", waitMs: 20 });
    hub.deny(rec.id);
    expect((await client.status(rec.id)).state).toBe("denied");
    expect(plugin.received).toEqual([]);
    expect(() => hub.approve(rec.id)).toThrow(BridgeError);
  });
  it("marks a change 'failed' when read-back does not confirm it (no false verified)", async () => {
    const { client, hub, plugin } = await paired();
    plugin.lie = true;
    const rec = await client.request("instance.create", { parentPath: "Workspace", className: "Part", name: "Ghost" }, { requester: "a", waitMs: 20 });
    hub.approve(rec.id);
    const done = await client.status(rec.id, 5000);
    expect(done.state).toBe("failed");
    expect(done.error?.code).toBe("verification_failed");
  });
  it("detects concurrent script edits with expectedHash", async () => {
    const { client, hub, plugin } = await paired();
    plugin.tree.set("ServerScriptService/Main", { className: "Script", name: "Main", props: {}, source: "print(1)" });
    const read = await client.request("script.read", { path: "ServerScriptService/Main" }, { requester: "a" });
    const hash = (read.result as any).hash;
    expect(hash).toBe(fnv1a("print(1)"));
    plugin.tree.get("ServerScriptService/Main")!.source = "print('edited by a human')"; // changes in Studio meanwhile
    const w = await client.request("script.write", { path: "ServerScriptService/Main", source: "print(2)", expectedHash: hash }, { requester: "a", waitMs: 20 });
    hub.approve(w.id);
    const done = await client.status(w.id, 5000);
    expect(done.state).toBe("failed");
    expect(done.error?.message).toMatch(/changed in Studio/);
    expect(plugin.tree.get("ServerScriptService/Main")!.source).toBe("print('edited by a human')");
  });
  it("destructive operations need approval and are verified by absence", async () => {
    const { client, hub, plugin } = await paired();
    plugin.tree.set("Workspace/Old", { className: "Part", name: "Old", props: {} });
    const rec = await client.request("instance.delete", { path: "Workspace/Old" }, { requester: "a", waitMs: 20 });
    expect(rec).toMatchObject({ state: "requested", level: "destructive" });
    hub.approve(rec.id);
    expect((await client.status(rec.id, 5000)).state).toBe("verified");
    expect(plugin.tree.has("Workspace/Old")).toBe(false);
  });
  it("validates arguments before anything is queued", async () => {
    const { client, plugin } = await paired();
    const bad = async (op: string, args: unknown) => client.request(op, args, { requester: "a", waitMs: 0 }).then(() => "accepted", (e) => (e as BridgeError).code);
    expect(await bad("instance.create", { parentPath: "Workspace", className: "Terrain", name: "x" })).toBe("invalid");
    expect(await bad("instance.create", { parentPath: "Workspace", className: "Part", name: "a/b" })).toBe("invalid");
    expect(await bad("instance.setProperties", { path: "Workspace", properties: { Parent: { t: "Vector3", v: [0, 0, 0] } } })).toBe("invalid");
    expect(await bad("instance.setProperties", { path: "Workspace", properties: { Source: "evil()" } })).toBe("invalid");
    expect(await bad("explorer.list", { path: "Workspace//Map" })).toBe("invalid");
    expect(await bad("explorer.list", { depth: 99 })).toBe("invalid");
    expect(await bad("studio.eval", { code: "x" })).toBe("invalid");
    expect(await bad("script.write", { path: "S", source: "x".repeat(200_001) })).toBe("invalid");
    expect(plugin.received).toEqual([]);
  });
  it("exposes no arbitrary-code operation", () => { expect(Object.keys(OPS).some((k) => /eval|exec|luau|run/i.test(k))).toBe(false); });
});

describe("failure handling", () => {
  it("reports a timeout when Studio never answers", async () => {
    const { client, plugin } = await paired({ commandTimeoutMs: 300 });
    plugin.silent = true;
    const rec = await client.request("selection.get", {}, { requester: "a", waitMs: 3000 });
    expect(rec.state).toBe("failed");
    expect(rec.error?.code).toBe("timeout");
  });
  it("fails in-flight work and rejects new work when the session is lost", async () => {
    const { client, plugin, hub } = await paired({ sessionTimeoutMs: 400, commandTimeoutMs: 5000 });
    plugin.silent = true;
    const p = client.request("selection.get", {}, { requester: "a", waitMs: 5000 });
    await new Promise((r) => setTimeout(r, 100));
    plugin.stop();
    hub.disconnect(hub.listSessions()[0]!);
    const rec = await p;
    expect(rec).toMatchObject({ state: "failed", error: { code: "session_lost" } });
    await expect(client.request("selection.get", {}, { requester: "a" })).rejects.toMatchObject({ code: "no_session" });
  });
  it("explains clearly when no Studio is connected or the desktop is not running", async () => {
    const { client } = await setup();
    await expect(client.request("selection.get", {}, { requester: "a" })).rejects.toMatchObject({ code: "no_session" });
    const orphan = new BridgeClient(tmpDir("of-none-"));
    await expect(orphan.sessions()).rejects.toMatchObject({ code: "unavailable" });
  });
  it("requires a session id when several Studios are connected", async () => {
    const { hub, base } = await setup();
    const a = new FakePlugin(base), b = new FakePlugin(base);
    await a.pair(hub.pairingCode().code); await b.pair(hub.pairingCode().code);
    expect(() => hub.submit({ op: "selection.get", args: {}, requester: "x" })).toThrow(/pass sessionId/);
  });
  it("serves plugin output without bothering Studio", async () => {
    const { client, plugin } = await paired();
    await plugin.post("/v1/output", { lines: [{ level: "error", message: "Script error at line 3" }] });
    const rec = await client.request("output.recent", { limit: 10 }, { requester: "a" });
    expect((rec.result as any).lines[0]).toMatchObject({ level: "error", message: "Script error at line 3" });
    expect(plugin.received).toEqual([]);
  });
  it("fnv1a matches the standard test vectors the plugin uses", () => {
    expect(fnv1a("")).toBe("811c9dc5");
    expect(fnv1a("a")).toBe("e40c292c");
    expect(fnv1a("foobar")).toBe("bf9cf968");
  });
});

describe("Studio tools through the MCP gateway (fake plugin)", () => {
  it("proposes a change, waits for approval, and logs only what really happened", async () => {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    const { home, hub, plugin } = await paired();
    const projectRoot = tmpDir();
    const { studioAuditWriter } = await import("../apps/desktop/src/main/studio.js");
    hub.on("op", studioAuditWriter(path.join(home, "state"))); // what the desktop does
    const stdio = path.resolve(import.meta.dirname, "../servers/gateway/dist/stdio.js");
    const c = new Client({ name: "claude-code", version: "1" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [stdio, "--project", projectRoot, "--init", "--allow", "read,modify"], env: { ...(process.env as Record<string, string>), OPENFORGE_HOME: home }, stderr: "pipe" }));
    cleanup.push(() => c.close());
    const call = async (name: string, args: object = {}) => { const r = await c.callTool({ name, arguments: args }); return { isError: r.isError === true, body: JSON.parse((r.content as { text: string }[])[0]!.text) }; };

    expect((await call("openforge_studio_sessions")).body[0].studio.placeName).toBe("Fixture");
    hub.once("op", (op) => setTimeout(() => hub.approve(op.id), 50));
    const made = await call("openforge_studio_change", { op: "instance.create", args: { parentPath: "Workspace", className: "Part", name: "Door" } });
    expect(made.body).toMatchObject({ state: "verified", requester: "claude-code" });
    expect(plugin.tree.has("Workspace/Door")).toBe(true);

    hub.once("op", (op) => setTimeout(() => hub.deny(op.id), 20));
    const no = await call("openforge_studio_change", { op: "instance.rename", args: { path: "Workspace/Door", newName: "X" } });
    expect(no).toMatchObject({ isError: true, body: { state: "denied" } });

    const del = await call("openforge_studio_delete", { path: "Workspace/Door" }); // no destructive grant
    expect(del.body.error.code).toBe("permission_denied");
    expect(plugin.received).not.toContain("instance.delete");

    // One operation, one id, in the requesting project's own log.
    const id = JSON.parse(fs.readFileSync(path.join(projectRoot, ".openforge/project.json"), "utf8")).id;
    const { EventLog } = await import("@openforge/core");
    const log = new EventLog(path.join(home, "state", `${id}.sqlite`));
    const rows = log.list().filter((e) => e.tool.includes("studio") && e.level === "modify").reverse();
    log.close();
    const created = rows.filter((e) => e.operationId === rows[0]!.operationId).map((e) => e.state);
    expect(created).toEqual(["requested", "approved", "executed", "verified"]);
  }, 30_000);
});
