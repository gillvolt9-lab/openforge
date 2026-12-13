import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { z } from "zod";
import { BridgeError } from "./protocol.js";
import type { BridgeHub } from "./hub.js";

const MAX_BODY = 1_000_000;
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export interface BridgeServerInfo { port: number; agentToken: string }

/**
 * Local HTTP bridge. Loopback only; refuses browser requests (Origin header) and foreign Host headers
 * (DNS rebinding). Two audiences with different credentials:
 *   - the Studio plugin: pairs with a short code, then uses a per-session bearer token;
 *   - agents (through the gateway): a separate bearer token stored in $OPENFORGE_HOME/bridge.json (mode 600).
 * Approval of modify/destructive operations is NOT available over HTTP at all: only the desktop UI can approve.
 */
export class BridgeServer {
  readonly agentToken = crypto.randomBytes(32).toString("base64url");
  private server?: http.Server;
  private port = 0;

  constructor(private readonly hub: BridgeHub, private readonly opts: { preferredPort?: number; infoFile?: string } = {}) {}

  async start(): Promise<BridgeServerInfo> {
    this.server = http.createServer((req, res) => void this.handle(req, res).catch((e) => this.fail(res, e)));
    const listen = (port: number) => new Promise<void>((resolve, reject) => { this.server!.once("error", reject); this.server!.listen(port, "127.0.0.1", () => { this.server!.off("error", reject); resolve(); }); });
    try { await listen(this.opts.preferredPort ?? 17891); } catch { await listen(0); }
    this.port = (this.server.address() as { port: number }).port;
    if (this.opts.infoFile) {
      fs.mkdirSync(path.dirname(this.opts.infoFile), { recursive: true });
      fs.writeFileSync(this.opts.infoFile, JSON.stringify({ port: this.port, agentToken: this.agentToken, pid: process.pid }), { mode: 0o600 });
    }
    return { port: this.port, agentToken: this.agentToken };
  }

  async stop(): Promise<void> {
    if (this.opts.infoFile) fs.rmSync(this.opts.infoFile, { force: true });
    this.hub.close();
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }

  private send(res: http.ServerResponse, code: number, body?: unknown) {
    if (code === 204) return void res.writeHead(204).end();
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  }
  private fail(res: http.ServerResponse, e: unknown) {
    if (res.headersSent) return void res.end();
    if (e instanceof BridgeError) {
      const status = { denied: 403, invalid: 400, not_found: 404, no_session: 409, timeout: 504, session_lost: 410, unavailable: 503, cancelled: 409, plugin_error: 502 }[e.code];
      return this.send(res, status, { error: { code: e.code, message: e.message } });
    }
    this.send(res, 500, { error: { code: "internal", message: "Internal bridge error." } });
  }

  private async body(req: http.IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []; let n = 0;
    for await (const c of req) { n += (c as Buffer).length; if (n > MAX_BODY) throw new BridgeError("invalid", "Body too large."); chunks.push(c as Buffer); }
    if (n === 0) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BridgeError("invalid", "Invalid JSON."); }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    // Browser pages and rebinding attacks are never legitimate callers.
    if (req.headers.origin) return this.send(res, 403, { error: { code: "denied", message: "Browser requests are not allowed." } });
    // Rebinding uses a foreign hostname; some HTTP clients omit the port, so only the hostname is checked.
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") return this.send(res, 403, { error: { code: "denied", message: "Bad Host header." } });
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /v1/health") return this.send(res, 200, { ok: true, service: "openforge-bridge", version: 1 });

    if (route === "POST /v1/pair") {
      const b = z.object({ code: z.string().min(4).max(16), pluginVersion: z.string().max(20), studio: z.object({ placeName: z.string().max(200).optional(), placeId: z.number().optional(), gameId: z.number().optional(), mode: z.string().max(20).optional(), studioVersion: z.string().max(40).optional() }).default({}) }).parse(await this.body(req));
      const { session, token } = this.hub.pair(b.code, { pluginVersion: b.pluginVersion, studio: b.studio });
      return this.send(res, 200, { sessionId: session.id, token, pollWaitSeconds: 20 });
    }

    if (url.pathname.startsWith("/v1/agent/")) {
      if (!eq(bearer, this.agentToken)) return this.send(res, 401, { error: { code: "denied", message: "Unauthorized." } });
      if (route === "GET /v1/agent/sessions") return this.send(res, 200, { sessions: this.hub.listSessions().filter((s) => s.state === "connected") });
      if (route === "POST /v1/agent/request") {
        const b = z.object({ op: z.string().max(40), args: z.unknown().optional(), requester: z.string().max(100).default("agent"), sessionId: z.string().uuid().optional(), projectId: z.string().uuid().optional(), operationId: z.string().uuid().optional(), waitMs: z.number().int().min(0).max(60_000).default(15_000) }).parse(await this.body(req));
        const rec = this.hub.submit({ op: b.op, args: b.args, requester: b.requester, sessionId: b.sessionId, projectId: b.projectId, operationId: b.operationId });
        return this.send(res, 200, await this.hub.settle(rec.id, b.waitMs));
      }
      const m = /^\/v1\/agent\/requests\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (m && req.method === "GET") {
        const wait = Math.min(Number(url.searchParams.get("waitMs") ?? 0) || 0, 60_000);
        const rec = this.hub.get(m[1]!);
        if (!rec) throw new BridgeError("not_found", "Unknown operation.");
        return this.send(res, 200, wait ? await this.hub.settle(rec.id, wait) : rec);
      }
      if (m && req.method === "DELETE") return this.send(res, 200, this.hub.cancel(m[1]!));
      return this.send(res, 404, { error: { code: "not_found", message: "Unknown route." } });
    }

    // Plugin endpoints: per-session bearer token.
    const session = this.hub.authenticate(bearer);
    if (!session) return this.send(res, 401, { error: { code: "denied", message: "Unauthorized or expired session." } });
    this.hub.touch(session);
    if (route === "GET /v1/poll") {
      const wait = Math.min(Math.max(Number(url.searchParams.get("wait") ?? 20), 0), 25) * 1000;
      const ac = new AbortController();
      res.on("close", () => ac.abort());
      const cmd = await this.hub.poll(session, wait, ac.signal);
      return cmd ? this.send(res, 200, { command: cmd }) : this.send(res, 204);
    }
    if (route === "POST /v1/result") {
      const b = z.object({ id: z.string().uuid(), ok: z.boolean(), result: z.unknown().optional(), error: z.object({ code: z.string().max(40).optional(), message: z.string().max(2000).optional() }).optional() }).parse(await this.body(req));
      return this.send(res, 200, { accepted: this.hub.complete(session, b.id, b) });
    }
    if (route === "POST /v1/output") {
      const b = z.object({ lines: z.array(z.object({ ts: z.string().optional(), level: z.string().optional(), message: z.string().optional() })).max(200) }).parse(await this.body(req));
      this.hub.pushOutput(session, b.lines);
      return this.send(res, 200, { ok: true });
    }
    if (route === "POST /v1/disconnect") { this.hub.disconnect(session); return this.send(res, 200, { ok: true }); }
    return this.send(res, 404, { error: { code: "not_found", message: "Unknown route." } });
  }
}
