import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { EventLog, Project } from "@openforge/core";
import { startHttp } from "@openforge/gateway/http";
import { tmpDir } from "./helpers.js";

const STDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../servers/gateway/dist/stdio.js");
const cleanups: Array<() => Promise<void> | void> = [];
afterAll(async () => { for (const c of cleanups) await c(); });

function makeProject() {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "init.server.luau"), "print('hello world')\n");
  fs.writeFileSync(path.join(root, ".env"), "ROBLOX_KEY=supersecret");
  return root;
}

async function connectStdio(root: string, allow?: string) {
  const state = tmpDir("openforge-state-");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [STDIO, "--project", root, "--init", ...(allow ? ["--allow", allow] : [])],
    env: { ...(process.env as Record<string, string>), OPENFORGE_STATE_DIR: state },
    stderr: "pipe",
  });
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(transport);
  cleanups.push(() => client.close());
  return { client, state };
}

const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]!.text);
const json = (r: unknown) => JSON.parse(text(r));

describe("MCP gateway over stdio (demo 1: agent inspects an approved project)", () => {
  it("lists tools, resources and reads a real file", async () => {
    const root = makeProject();
    const { client } = await connectStdio(root);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["openforge_project_info", "openforge_list_files", "openforge_read_file", "openforge_generate_image"]));

    const info = json(await client.callTool({ name: "openforge_project_info", arguments: {} }));
    expect(info.manifest.platform).toBe("roblox");
    expect(info.grantedPermissions).toEqual(["read"]);

    const files = json(await client.callTool({ name: "openforge_list_files", arguments: { path: "src" } }));
    expect(files.entries.map((e: { path: string }) => e.path)).toEqual(["src/init.server.luau"]);

    const file = json(await client.callTool({ name: "openforge_read_file", arguments: { path: "src/init.server.luau" } }));
    expect(file.content).toBe("print('hello world')\n");

    const resources = (await client.listResources()).resources.map((r) => r.uri);
    expect(resources).toEqual(expect.arrayContaining(["openforge://project/manifest", "openforge://project/rules"]));
    const manifest = await client.readResource({ uri: "openforge://project/manifest" });
    expect(JSON.parse(manifest.contents[0]!.text as string).name).toBeTruthy();
  });

  it("refuses traversal, absolute paths and secrets with structured errors", async () => {
    const { client } = await connectStdio(makeProject());
    for (const p of ["../../etc/passwd", "/etc/passwd", ".env"]) {
      const r = await client.callTool({ name: "openforge_read_file", arguments: { path: p } });
      expect(r.isError).toBe(true);
      expect(json(r).error.code).toBe("path_denied");
    }
  });

  it("validates tool arguments", async () => {
    const { client } = await connectStdio(makeProject());
    const r = await client.callTool({ name: "openforge_read_file", arguments: { path: 123 } }).catch((e) => e);
    expect(r instanceof Error || (r as { isError?: boolean }).isError).toBeTruthy();
  });

  it("denies writes without the modify grant and audits the denial", async () => {
    const { client, state } = await connectStdio(makeProject());
    const r = await client.callTool({ name: "openforge_generate_image", arguments: { prompt: "icon" } });
    expect(r.isError).toBe(true);
    expect(json(r).error.code).toBe("permission_denied");
    const dbs = fs.readdirSync(state).filter((f) => f.endsWith(".sqlite"));
    const log = new EventLog(path.join(state, dbs[0]!));
    const states = log.list().filter((e) => e.tool === "openforge_generate_image").map((e) => e.state);
    expect(states).toContain("denied");
    expect(states).not.toContain("executed");
    log.close();
  });
});

describe("MCP gateway generation (demo 2: provider abstraction -> mock asset)", () => {
  it("generates a mock image through the tool and verifies it", async () => {
    const root = makeProject();
    const { client, state } = await connectStdio(root, "read,modify");
    const providers = json(await client.callTool({ name: "openforge_list_providers", arguments: {} }));
    expect(providers[0]).toMatchObject({ id: "mock", synthetic: true });

    const res = json(await client.callTool({ name: "openforge_generate_image", arguments: { prompt: "dark and gold inventory icon", size: 128, count: 2 } }));
    expect(res.assets).toHaveLength(2);
    expect(res.assets[0]).toMatchObject({ provider: "mock", synthetic: true, approval: "pending", width: 128, height: 128 });
    expect(fs.existsSync(path.join(root, res.assets[0].file))).toBe(true);

    const listed = json(await client.callTool({ name: "openforge_list_assets", arguments: {} }));
    expect(listed).toHaveLength(2);

    const dbs = fs.readdirSync(state).filter((f) => f.endsWith(".sqlite"));
    const log = new EventLog(path.join(state, dbs[0]!));
    const lifecycle = log.list().filter((e) => e.tool === "openforge_generate_image").map((e) => e.state).reverse();
    expect(lifecycle).toEqual(["requested", "approved", "executed", "verified"]);
    log.close();
  });
});

describe("MCP gateway over Streamable HTTP", () => {
  it("rejects missing/wrong tokens and serves authenticated clients", async () => {
    const root = makeProject();
    const state = tmpDir("openforge-state-");
    const token = "t".repeat(24);
    const server = await startHttp({ projectRoot: root, init: true, stateDir: state }, { token, port: 0 });
    cleanups.push(() => new Promise<void>((r) => server.close(() => r())));
    const port = (server.address() as { port: number }).port;
    const url = new URL(`http://127.0.0.1:${port}/mcp`);

    const noAuth = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(noAuth.status).toBe(401);
    const badOrigin = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, origin: "https://evil.example" }, body: "{}" });
    expect(badOrigin.status).toBe(403);

    const client = new Client({ name: "http-agent", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    cleanups.push(() => client.close());
    const info = json(await client.callTool({ name: "openforge_project_info", arguments: {} }));
    expect(info.grantedPermissions).toEqual(["read"]);
  });
});

describe("HTTP gateway as a command", () => {
  it("starts when run directly from a path containing spaces", async () => {
    const { spawn } = await import("node:child_process");
    const link = path.join(tmpDir(), "with space");
    fs.symlinkSync(path.resolve(import.meta.dirname, ".."), link, "junction");
    const project = tmpDir();
    Project.open(project, { init: true });
    const child = spawn(process.execPath, [path.join(link, "servers/gateway/dist/http.js"), "--project", project, "--port", "0"], { env: { ...process.env, OPENFORGE_HTTP_TOKEN: "x".repeat(24), OPENFORGE_STATE_DIR: tmpDir() } });
    try {
      const line = await new Promise<string>((resolve, reject) => {
        let err = "";
        child.stderr.on("data", (d) => { err += d; if (err.includes("gateway ready")) resolve(err); });
        child.on("exit", (c) => reject(new Error(`exited ${c}: ${err}`)));
      });
      expect(line).toMatch(/http:\/\/127\.0\.0\.1:\d+\/mcp/);
    } finally { child.kill(); }
  });
});
