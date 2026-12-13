import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { EventRecord, OperationState, PermissionLevel } from "@openforge/shared-types";

export interface NewEvent {
  operationId: string;
  actor: string;
  tool: string;
  level: PermissionLevel;
  state: OperationState;
  args?: unknown;
  detail?: unknown;
}

const REDACT = /(key|token|secret|password|authorization)/i;

/** Remove anything that looks like a credential before it reaches the log. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : redact(v, depth + 1)]),
  );
}

/**
 * Append-only audit log in SQLite. Rows are never updated: each state change
 * of an operation (requested -> approved -> executed -> verified) is its own row.
 */
export class EventLog {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    // Several processes (gateway, desktop) share one log: WAL + busy timeout avoid lock errors.
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      operation_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      tool TEXT NOT NULL,
      level TEXT NOT NULL,
      state TEXT NOT NULL,
      args TEXT,
      detail TEXT
    );
    CREATE INDEX IF NOT EXISTS events_op ON events(operation_id);`);
  }

  record(e: NewEvent): void {
    this.db
      .prepare("INSERT INTO events (ts, operation_id, actor, tool, level, state, args, detail) VALUES (?,?,?,?,?,?,?,?)")
      .run(
        new Date().toISOString(), e.operationId, e.actor, e.tool, e.level, e.state,
        e.args === undefined ? null : JSON.stringify(redact(e.args)),
        e.detail === undefined ? null : JSON.stringify(redact(e.detail)),
      );
  }

  list(opts: { limit?: number; operationId?: string } = {}): EventRecord[] {
    const limit = opts.limit ?? 100;
    const rows = (opts.operationId
      ? this.db.prepare("SELECT * FROM events WHERE operation_id = ? ORDER BY id DESC LIMIT ?").all(opts.operationId, limit)
      : this.db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT ?").all(limit)) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r.id as number,
      ts: r.ts as string,
      operationId: r.operation_id as string,
      actor: r.actor as string,
      tool: r.tool as string,
      level: r.level as PermissionLevel,
      state: r.state as OperationState,
      args: r.args ? JSON.parse(r.args as string) : undefined,
      detail: r.detail ? JSON.parse(r.detail as string) : undefined,
    }));
  }

  close(): void {
    this.db.close();
  }
}
