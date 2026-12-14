import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AgentProfile, Handoff, HandoffInput, Task, type TaskEvent, type TaskStatus } from "@openforge/shared-types";
import { OPENFORGE_DIR, type Project } from "./project.js";

export class TaskError extends Error {
  constructor(readonly code: "not_found" | "not_owner" | "already_owned" | "file_conflict" | "invalid_state", message: string) {
    super(message);
    this.name = "TaskError";
  }
}

export interface FileConflict { path: string; taskId: string; taskTitle: string; owner: string | null }

export interface ContextPackage {
  note: string;
  task: Task;
  handoffs: Handoff[];
  projectRules: string;
  /** Other active tasks touching the same files. */
  conflicts: FileConflict[];
  timeline: TaskEvent[];
  /** Registered agents whose capabilities cover what the task requires. */
  suggestedAgents: string[];
}

/**
 * Task ownership and agent handoffs, stored per project in `.openforge/tasks.sqlite`.
 * Only structured project state is shared between agents, never private model context.
 */
export class TaskStore {
  private readonly db: DatabaseSync;

  constructor(private readonly project: Project) {
    const dir = path.join(project.root, OPENFORGE_DIR);
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, "tasks.sqlite"));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL,
        owner TEXT, files TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS handoffs (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, from_agent TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, ts TEXT NOT NULL, agent TEXT NOT NULL, event TEXT NOT NULL, detail TEXT);
      CREATE TABLE IF NOT EXISTS agents (name TEXT PRIMARY KEY, capabilities TEXT NOT NULL, registered_at TEXT NOT NULL);`);
    // Databases created before capability matching lack this column.
    const columns = this.db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
    if (!columns.some((c) => c.name === "requires")) this.db.exec("ALTER TABLE tasks ADD COLUMN requires TEXT NOT NULL DEFAULT '[]'");
  }

  private row(r: Record<string, unknown>): Task {
    return Task.parse({
      id: r.id, title: r.title, description: r.description, status: r.status, owner: r.owner ?? null,
      claimedFiles: JSON.parse(r.files as string), requires: JSON.parse((r.requires as string) ?? "[]"), createdAt: r.created_at, updatedAt: r.updated_at,
    });
  }

  get(id: string): Task {
    const r = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
    if (!r) throw new TaskError("not_found", `Unknown task: ${id}`);
    return this.row(r);
  }

  list(opts: { status?: TaskStatus } = {}): Task[] {
    const rows = (opts.status
      ? this.db.prepare("SELECT * FROM tasks WHERE status = ? ORDER BY created_at DESC").all(opts.status)
      : this.db.prepare("SELECT * FROM tasks ORDER BY created_at DESC").all()) as Record<string, unknown>[];
    return rows.map((r) => this.row(r));
  }

  private note(taskId: string, agent: string, event: string, detail?: string): void {
    this.db.prepare("INSERT INTO task_events (task_id, ts, agent, event, detail) VALUES (?,?,?,?,?)").run(taskId, new Date().toISOString(), agent, event, detail ?? null);
  }

  timeline(id: string): TaskEvent[] {
    return (this.db.prepare("SELECT ts, agent, event, detail FROM task_events WHERE task_id=? ORDER BY id").all(id) as unknown as TaskEvent[])
      .map((e) => ({ ...e, detail: e.detail ?? undefined }));
  }

  registerAgent(name: string, capabilities: string[]): AgentProfile {
    const profile = AgentProfile.parse({ name, capabilities: [...new Set(capabilities.map((c) => c.trim().toLowerCase()).filter(Boolean))], registeredAt: new Date().toISOString() });
    this.db.prepare("INSERT INTO agents (name, capabilities, registered_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET capabilities=excluded.capabilities, registered_at=excluded.registered_at")
      .run(profile.name, JSON.stringify(profile.capabilities), profile.registeredAt);
    return profile;
  }

  agents(): AgentProfile[] {
    return (this.db.prepare("SELECT * FROM agents ORDER BY name").all() as { name: string; capabilities: string; registered_at: string }[])
      .map((a) => AgentProfile.parse({ name: a.name, capabilities: JSON.parse(a.capabilities), registeredAt: a.registered_at }));
  }

  suggest(task: Task): string[] {
    if (!task.requires.length) return [];
    return this.agents().filter((a) => task.requires.every((r) => a.capabilities.includes(r))).map((a) => a.name);
  }

  /** Retry: put a finished or blocked task back in the queue. */
  reopen(id: string, agent: string, reason = ""): Task {
    const t = this.get(id);
    if (t.status !== "done" && t.status !== "blocked") throw new TaskError("invalid_state", "Only done or blocked tasks can be reopened.");
    this.db.prepare("UPDATE tasks SET owner=NULL, status='open', files='[]', updated_at=? WHERE id=?").run(new Date().toISOString(), id);
    this.note(id, agent, "reopened", reason);
    return this.get(id);
  }

  create(input: { title: string; description?: string; requires?: string[] }, agent = "user"): Task {
    if (!input.title.trim()) throw new TaskError("invalid_state", "Title is required.");
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db.prepare("INSERT INTO tasks (id,title,description,status,owner,files,requires,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, input.title.trim(), input.description ?? "", "open", null, "[]", JSON.stringify((input.requires ?? []).map((r) => r.trim().toLowerCase()).filter(Boolean)), now, now);
    this.note(id, agent, "created");
    return this.get(id);
  }

  private normalise(files: string[]): string[] {
    return [...new Set(files.map((f) => this.project.relativeSafe(f)))];
  }

  /** Active tasks (owned, not done) that claim any of `files`, excluding `exceptTaskId`. */
  conflictsFor(files: string[], exceptTaskId?: string): FileConflict[] {
    const wanted = new Set(files);
    const out: FileConflict[] = [];
    for (const t of this.list()) {
      if (t.id === exceptTaskId || t.status === "done" || !t.owner) continue;
      for (const f of t.claimedFiles) if (wanted.has(f)) out.push({ path: f, taskId: t.id, taskTitle: t.title, owner: t.owner });
    }
    return out;
  }

  /** Claim ownership (and optionally files). Refuses if owned by someone else or files collide. */
  claim(id: string, agent: string, files: string[] = []): Task {
    const t = this.get(id);
    if (t.status === "done") throw new TaskError("invalid_state", "Task is already done.");
    if (t.owner && t.owner !== agent) throw new TaskError("already_owned", `Task is owned by "${t.owner}".`);
    const paths = this.normalise(files);
    const conflicts = this.conflictsFor(paths, id);
    if (conflicts.length) {
      throw new TaskError("file_conflict", `Files already claimed by another active task: ${conflicts.map((c) => `${c.path} (${c.owner})`).join(", ")}`);
    }
    const merged = [...new Set([...t.claimedFiles, ...paths])];
    this.db.prepare("UPDATE tasks SET owner=?, status='in_progress', files=?, updated_at=? WHERE id=?")
      .run(agent, JSON.stringify(merged), new Date().toISOString(), id);
    this.note(id, agent, "claimed", paths.join(", "));
    return this.get(id);
  }

  private requireOwner(t: Task, agent: string) {
    if (t.owner !== agent) throw new TaskError("not_owner", t.owner ? `Only the owner ("${t.owner}") can do this.` : "Claim the task first.");
  }

  setStatus(id: string, agent: string, status: TaskStatus): Task {
    const t = this.get(id);
    this.requireOwner(t, agent);
    this.db.prepare("UPDATE tasks SET status=?, updated_at=? WHERE id=?").run(status, new Date().toISOString(), id);
    this.note(id, agent, `status: ${status}`);
    return this.get(id);
  }

  release(id: string, agent: string): Task {
    const t = this.get(id);
    this.requireOwner(t, agent);
    this.note(id, agent, "released");
    this.db.prepare("UPDATE tasks SET owner=NULL, status='open', files='[]', updated_at=? WHERE id=?").run(new Date().toISOString(), id);
    return this.get(id);
  }

  /** Human override for a stuck task: clears owner and file claims regardless of who owns it. */
  forceRelease(id: string): Task {
    this.get(id);
    this.note(id, "user", "force released");
    this.db.prepare("UPDATE tasks SET owner=NULL, status='open', files='[]', updated_at=? WHERE id=?").run(new Date().toISOString(), id);
    return this.get(id);
  }

  /** Record a structured handoff and release ownership so another agent can claim the task. */
  handoff(id: string, agent: string, input: unknown): Handoff {
    const t = this.get(id);
    this.requireOwner(t, agent);
    const body = HandoffInput.parse(input);
    const h: Handoff = { ...body, id: crypto.randomUUID(), taskId: id, fromAgent: agent, createdAt: new Date().toISOString() };
    this.db.prepare("INSERT INTO handoffs (id,task_id,from_agent,body,created_at) VALUES (?,?,?,?,?)").run(h.id, id, agent, JSON.stringify(h), h.createdAt);
    this.note(id, agent, "handed off", h.summary);
    this.db.prepare("UPDATE tasks SET owner=NULL, status='open', files='[]', updated_at=? WHERE id=?").run(h.createdAt, id);
    return h;
  }

  handoffs(id: string): Handoff[] {
    this.get(id);
    return (this.db.prepare("SELECT body FROM handoffs WHERE task_id=? ORDER BY created_at DESC").all(id) as { body: string }[])
      .map((r) => Handoff.parse(JSON.parse(r.body)));
  }

  /** Everything a successor agent needs: task, prior handoffs, project rules, collisions. */
  contextFor(id: string): ContextPackage {
    const task = this.get(id);
    const handoffs = this.handoffs(id);
    const files = [...new Set([...task.claimedFiles, ...(handoffs[0]?.filesChanged ?? [])])];
    let projectRules = "";
    try { projectRules = this.project.readFile(".openforge/rules.md").content; } catch { /* rules are optional */ }
    return {
      note: "Shared project state only. Earlier agents' private conversation is not available; rely on this record and verify before trusting 'validation' claims.",
      task, handoffs, projectRules, conflicts: this.conflictsFor(files, id), timeline: this.timeline(id), suggestedAgents: this.suggest(task),
    };
  }

  close(): void {
    this.db.close();
  }
}
