#!/usr/bin/env node
import crypto from "node:crypto";
import http from "node:http";
import { parseArgs } from "node:util";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { EventLog, Project } from "@openforge/core";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openforgeHome } from "@openforge/providers";
import { bootstrap, type GatewayConfig } from "./bootstrap.js";

const MAX_BODY = 1_000_000;

function tokenOk(header: string | undefined, token: string): boolean {
  const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

/**
 * Streamable HTTP endpoint, stateless (one server per request).
 * Binds to 127.0.0.1 only, requires a bearer token, rejects foreign Origin headers.
 */
export function startHttp(cfg: GatewayConfig, opts: { token: string; port: number }): Promise<http.Server> {
  if (opts.token.length < 16) throw new Error("HTTP token must be at least 16 characters.");
  const project = Project.open(path.resolve(cfg.projectRoot), { init: cfg.init });
  const stateDir = cfg.stateDir ?? process.env.OPENFORGE_STATE_DIR ?? path.join(openforgeHome(), "state");
  const sharedLog = new EventLog(path.join(stateDir, `${project.manifest.id}.sqlite`));
  const httpServer = http.createServer(async (req, res) => {
    const send = (code: number, msg: string) => { res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify({ error: msg })); };
    if (req.url !== "/mcp") return send(404, "not found");
    if (req.headers.origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin)) return send(403, "origin not allowed");
    if (!tokenOk(req.headers.authorization, opts.token)) return send(401, "unauthorized");
    if (req.method !== "POST") return send(405, "method not allowed (stateless server)");
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > MAX_BODY) return send(413, "body too large");
      chunks.push(c as Buffer);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(400, "invalid json"); }
    const { server, tasks, usage } = await bootstrap({ ...cfg, actor: "http-client", log: sharedLog });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { void transport.close(); void server.close(); tasks.close(); usage.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  return new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.once("close", () => sharedLog.close());
    httpServer.listen(opts.port, "127.0.0.1", () => resolve(httpServer));
  });
}

// pathToFileURL: a naive "file://" + path breaks on Windows and on paths containing spaces.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const { values } = parseArgs({ options: { project: { type: "string" }, allow: { type: "string" }, port: { type: "string", default: "8787" } } });
  const token = process.env.OPENFORGE_HTTP_TOKEN;
  const projectRoot = values.project ?? process.env.OPENFORGE_PROJECT;
  if (!projectRoot || !token) {
    console.error("Usage: OPENFORGE_HTTP_TOKEN=<16+ chars> openforge-gateway-http --project <dir> [--allow read] [--port 8787]");
    process.exit(2);
  }
  const s = await startHttp({ projectRoot, allow: values.allow }, { token, port: Number(values.port) });
  console.error(`[openforge] gateway ready on http://127.0.0.1:${(s.address() as { port: number }).port}/mcp`);
}
