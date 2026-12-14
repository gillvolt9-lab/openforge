import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Project, TaskError, TaskStore } from "@openforge/core";
import { tmpDir } from "./helpers.js";

const STDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../servers/gateway/dist/stdio.js");

describe("TaskStore", () => {
  const mk = () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "src", "a.luau"), "");
    return new TaskStore(Project.open(root, { init: true }));
  };
  it("enforces ownership", () => {
    const s = mk();
    const t = s.create({ title: "Robbery" });
    s.claim(t.id, "claude");
    expect(() => s.claim(t.id, "codex")).toThrow(/owned by/);
    expect(() => s.setStatus(t.id, "codex", "done")).toThrow(TaskError);
    expect(s.setStatus(t.id, "claude", "blocked").status).toBe("blocked");
  });
  it("detects file conflicts between active tasks and normalises paths", () => {
    const s = mk();
    const a = s.create({ title: "A" }); const b = s.create({ title: "B" });
    s.claim(a.id, "claude", ["src/a.luau"]);
    expect(() => s.claim(b.id, "codex", ["./src/../src/a.luau"])).toThrow(/already claimed/);
    s.setStatus(a.id, "claude", "done");
    expect(s.claim(b.id, "codex", ["src/a.luau"]).claimedFiles).toEqual(["src/a.luau"]);
  });
  it("rejects claimed paths outside the project", () => {
    const s = mk();
    const t = s.create({ title: "x" });
    expect(() => s.claim(t.id, "claude", ["../outside"])).toThrow();
  });
  it("handoff releases the task and the successor gets the structured package", () => {
    const s = mk();
    const t = s.create({ title: "Robbery", description: "bank heist" });
    s.claim(t.id, "claude", ["src/a.luau"]);
    s.handoff(t.id, "claude", { summary: "Vault door done", decisions: ["use ProximityPrompt"], filesChanged: ["src/a.luau"], validation: ["selene: not run"], outstanding: ["alarm"] });
    expect(s.get(t.id)).toMatchObject({ owner: null, status: "open", claimedFiles: [] });
    const ctx = s.contextFor(t.id);
    expect(ctx.handoffs[0]).toMatchObject({ fromAgent: "claude", summary: "Vault door done", outstanding: ["alarm"] });
    expect(ctx.projectRules).toContain("Project rules");
    expect(() => s.handoff(t.id, "claude", { summary: "again" })).toThrow(/Claim the task/);
  });
  it("validates handoff input", () => {
    const s = mk();
    const t = s.create({ title: "x" }); s.claim(t.id, "claude");
    expect(() => s.handoff(t.id, "claude", { summary: "" })).toThrow();
  });
});

describe("handoff between two MCP agents", () => {
  const clients: Client[] = [];
  afterAll(async () => { for (const c of clients) await c.close(); });
  async function agent(name: string, root: string, state: string) {
    const c = new Client({ name, version: "1.0.0" });
    await c.connect(new StdioClientTransport({
      command: process.execPath, args: [STDIO, "--project", root, "--init", "--allow", "read,modify"],
      env: { ...(process.env as Record<string, string>), OPENFORGE_STATE_DIR: state }, stderr: "pipe",
    }));
    clients.push(c);
    const call = async (n: string, a: object = {}) => {
      const r = await c.callTool({ name: n, arguments: a });
      return { isError: r.isError === true, body: JSON.parse((r.content as { text: string }[])[0]!.text) };
    };
    return call;
  }
  it("claude implements, hands off; codex continues with context; conflicts are refused", async () => {
    const root = tmpDir(); const state = tmpDir("of-state-");
    fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src", "vault.luau"), "");
    const claude = await agent("claude-code", root, state);
    const codex = await agent("codex", root, state);

    const created = await claude("openforge_task_create", { title: "Bank robbery", description: "vault + alarm" });
    const id = created.body.id;
    expect((await claude("openforge_task_claim", { taskId: id, files: ["src/vault.luau"] })).body.owner).toBe("claude-code");

    const other = await codex("openforge_task_claim", { taskId: id });
    expect(other.isError).toBe(true);
    expect(other.body.error.code).toBe("already_owned");
    const wrongOwner = await codex("openforge_task_handoff", { taskId: id, summary: "hijack" });
    expect(wrongOwner.body.error.code).toBe("not_owner");

    const t2 = (await codex("openforge_task_create", { title: "Alarm" })).body.id;
    const conflict = await codex("openforge_task_claim", { taskId: t2, files: ["src/vault.luau"] });
    expect(conflict.body.error.code).toBe("file_conflict");

    const h = await claude("openforge_task_handoff", {
      taskId: id, summary: "Vault door implemented", decisions: ["ProximityPrompt for interaction"],
      filesChanged: ["src/vault.luau"], validation: ["no checks run"], outstanding: ["alarm system"], toAgent: "codex",
    });
    expect(h.isError).toBe(false);

    const ctx = await codex("openforge_task_context", { taskId: id });
    expect(ctx.body.handoffs[0]).toMatchObject({ fromAgent: "claude-code", summary: "Vault door implemented", outstanding: ["alarm system"] });
    const claimed = await codex("openforge_task_claim", { taskId: id, files: ["src/vault.luau"] });
    expect(claimed.body.owner).toBe("codex");
  });
});

describe("agent registry, timeline, retry", () => {
  it("suggests capable agents, records a timeline and reopens finished work", () => {
    const s = new TaskStore(Project.open(tmpDir(), { init: true }));
    s.registerAgent("codex", ["Luau", "review"]);
    s.registerAgent("claude-code", ["luau", "ui"]);
    s.registerAgent("codex", ["luau"]); // re-registering replaces
    const t = s.create({ title: "HUD", requires: ["luau", "UI"] });
    expect(s.contextFor(t.id).suggestedAgents).toEqual(["claude-code"]);
    s.claim(t.id, "claude-code");
    expect(() => s.reopen(t.id, "codex")).toThrow(/done or blocked/);
    s.setStatus(t.id, "claude-code", "done");
    expect(s.reopen(t.id, "codex", "tests failed")).toMatchObject({ status: "open", owner: null });
    expect(s.timeline(t.id).map((e) => e.event)).toEqual(["created", "claimed", "status: done", "reopened"]);
  });
  it("migrates a database created before capability matching", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const root = tmpDir();
    Project.open(root, { init: true });
    const old = new DatabaseSync(path.join(root, ".openforge", "tasks.sqlite"));
    old.exec("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL, owner TEXT, files TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL); INSERT INTO tasks VALUES ('5f6b1f0e-0000-4000-8000-000000000000','Old','','open',NULL,'[]','2026-01-01','2026-01-01')");
    old.close();
    const s = new TaskStore(Project.open(root));
    expect(s.list()[0]).toMatchObject({ title: "Old", requires: [] });
  });
});
