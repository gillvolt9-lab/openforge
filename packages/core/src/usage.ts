import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { OPENFORGE_DIR, type Project } from "./project.js";

/** Per-project daily ledger of estimated provider spend (USD). */
export class UsageLedger {
  private readonly db: DatabaseSync;
  constructor(project: Project) {
    const dir = path.join(project.root, OPENFORGE_DIR);
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, "usage.sqlite"));
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, ts TEXT NOT NULL, provider TEXT NOT NULL, usd REAL NOT NULL, units REAL)");
  }
  private static day = (d = new Date()) => d.toISOString().slice(0, 10);
  add(provider: string, usd: number, units?: number): void {
    this.db.prepare("INSERT INTO usage (day, ts, provider, usd, units) VALUES (?,?,?,?,?)").run(UsageLedger.day(), new Date().toISOString(), provider, usd, units ?? null);
  }
  /** Estimated spend so far today (UTC). */
  today(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(usd),0) AS s FROM usage WHERE day = ?").get(UsageLedger.day()) as { s: number }).s;
  }
  byProvider(): Array<{ provider: string; usd: number; units: number }> {
    return (this.db.prepare("SELECT provider, SUM(usd) AS usd, COALESCE(SUM(units),0) AS units FROM usage GROUP BY provider").all() as Array<{ provider: string; usd: number; units: number }>);
  }
  close(): void { this.db.close(); }
}
