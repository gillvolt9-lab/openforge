import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { PermissionLevel } from "@openforge/shared-types";
import { BridgeError, fnv1a, isOp, OPS, type OpName } from "./protocol.js";

export interface StudioInfo { placeName?: string; placeId?: number; gameId?: number; mode?: string; studioVersion?: string }
export interface SessionView { id: string; studio: StudioInfo; pluginVersion: string; connectedAt: string; lastSeen: string; state: "connected" | "disconnected" }
interface Session extends SessionView { token: string; queue: Command[]; waiter?: (c: Command | null) => void }
interface Command { id: string; op: string; args: unknown }

export type OpState = "requested" | "approved" | "denied" | "executing" | "executed" | "verified" | "failed" | "cancelled";
export interface OpRecord {
  id: string; sessionId: string; op: OpName;
  /** Audit identity of the requesting gateway, so approval-side rows land in that project's log. */
  projectId?: string; operationId?: string; args: unknown; level: PermissionLevel; summary: string; requester: string;
  state: OpState; createdAt: string; updatedAt: string; result?: unknown; error?: { code: string; message: string }; verified?: boolean;
}
const isTerminal = (r: OpRecord) => ["denied", "verified", "failed", "cancelled"].includes(r.state) || (r.level === "read" && r.state === "executed");

export interface HubOptions {
  /** A session with no poll or heartbeat for this long is considered lost. */
  sessionTimeoutMs?: number;
  commandTimeoutMs?: number;
  /** Called for every state change; the desktop app writes these to the audit log. */
  audit?: (r: OpRecord) => void;
  pairingTtlMs?: number;
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes
const nowIso = () => new Date().toISOString();

/**
 * Brokers between agents (via the gateway) and the Studio plugin. Read operations run immediately.
 * Modify and destructive operations wait for an explicit human approval, are executed by the plugin,
 * and are only marked "verified" after a read-back confirms the change.
 */
export class BridgeHub extends EventEmitter {
  private sessions = new Map<string, Session>();
  private tokens = new Map<string, string>(); // token -> session id
  private ops = new Map<string, OpRecord>();
  private inflight = new Map<string, { op: OpRecord; resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private output = new Map<string, Array<{ ts: string; level: string; message: string }>>();
  private pairing: { code: string; expires: number } = { code: "", expires: 0 };
  private failedPairs: number[] = [];
  private readonly sweeper: NodeJS.Timeout;

  constructor(private readonly opts: HubOptions = {}) {
    super();
    this.rotatePairingCode();
    this.sweeper = setInterval(() => this.sweep(), 5000);
    this.sweeper.unref();
  }

  close(): void {
    clearInterval(this.sweeper);
    for (const s of this.sessions.values()) this.dropSession(s, "Bridge shut down");
  }

  // ---------- pairing & sessions ----------
  rotatePairingCode(): string {
    const code = Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("");
    this.pairing = { code, expires: Date.now() + (this.opts.pairingTtlMs ?? 10 * 60_000) };
    return code;
  }
  pairingCode(): { code: string; expiresAt: string } { return { code: this.pairing.code, expiresAt: new Date(this.pairing.expires).toISOString() }; }

  pair(code: string, info: { pluginVersion: string; studio: StudioInfo }): { session: SessionView; token: string } {
    const recent = this.failedPairs.filter((t) => Date.now() - t < 60_000);
    if (recent.length >= 5) throw new BridgeError("denied", "Too many failed pairing attempts; wait a minute.");
    const a = Buffer.from(code.toUpperCase()), b = Buffer.from(this.pairing.code);
    if (Date.now() > this.pairing.expires || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      this.failedPairs = [...recent, Date.now()];
      throw new BridgeError("denied", "Invalid or expired pairing code.");
    }
    const id = crypto.randomUUID(), token = crypto.randomBytes(32).toString("base64url");
    const s: Session = { id, token, studio: info.studio, pluginVersion: info.pluginVersion, connectedAt: nowIso(), lastSeen: nowIso(), state: "connected", queue: [] };
    this.sessions.set(id, s); this.tokens.set(token, id);
    this.emit("session", this.view(s));
    return { session: this.view(s), token };
  }
  private view(s: Session): SessionView { const { token: _t, queue: _q, waiter: _w, ...v } = s; return v; }
  authenticate(token: string | undefined): Session | undefined {
    if (!token) return undefined;
    const id = this.tokens.get(token);
    const s = id ? this.sessions.get(id) : undefined;
    return s && s.state === "connected" ? s : undefined;
  }
  listSessions(): SessionView[] { return [...this.sessions.values()].map((s) => this.view(s)); }
  disconnect(s: { id: string }): void { const x = this.sessions.get(s.id); if (x) this.dropSession(x, "Plugin disconnected"); }
  touch(s: { id: string }): void { const x = this.sessions.get(s.id); if (x) x.lastSeen = nowIso(); }

  private dropSession(s: Session, why: string) {
    if (s.state === "disconnected") return;
    s.state = "disconnected"; this.tokens.delete(s.token);
    s.waiter?.(null); s.waiter = undefined;
    for (const [id, f] of this.inflight) if (f.op.sessionId === s.id) { clearTimeout(f.timer); this.inflight.delete(id); f.reject(new BridgeError("session_lost", why)); }
    this.emit("session", this.view(s));
  }
  private sweep() {
    const limit = this.opts.sessionTimeoutMs ?? 45_000;
    for (const s of this.sessions.values()) if (s.state === "connected" && Date.now() - Date.parse(s.lastSeen) > limit) this.dropSession(s, "Plugin stopped polling (session timed out)");
  }

  // ---------- plugin side ----------
  /** Long-poll: resolves with the next command for this session, or null after `waitMs`. */
  poll(s: { id: string }, waitMs: number, signal?: AbortSignal): Promise<Command | null> {
    const x = this.sessions.get(s.id);
    if (!x || x.state !== "connected") return Promise.resolve(null);
    x.lastSeen = nowIso();
    const next = x.queue.shift();
    if (next) return Promise.resolve(next);
    x.waiter?.(null);
    return new Promise((resolve) => {
      const done = (c: Command | null) => { clearTimeout(t); signal?.removeEventListener("abort", onAbort); x.waiter = undefined; resolve(c); };
      const t = setTimeout(() => done(null), waitMs);
      const onAbort = () => done(null);
      signal?.addEventListener("abort", onAbort, { once: true });
      x.waiter = done;
    });
  }
  complete(s: { id: string }, id: string, payload: { ok: boolean; result?: unknown; error?: { code?: string; message?: string } }): boolean {
    const f = this.inflight.get(id);
    if (!f || f.op.sessionId !== s.id) return false;
    clearTimeout(f.timer); this.inflight.delete(id);
    if (payload.ok) f.resolve(payload.result);
    else f.reject(new BridgeError(payload.error?.code === "not_found" ? "not_found" : "plugin_error", payload.error?.message ?? "Plugin reported an error", payload.error));
    return true;
  }
  pushOutput(s: { id: string }, lines: Array<{ ts?: string; level?: string; message?: string }>): void {
    const buf = this.output.get(s.id) ?? [];
    for (const l of lines.slice(0, 200)) buf.push({ ts: l.ts ?? nowIso(), level: String(l.level ?? "info").slice(0, 10), message: String(l.message ?? "").slice(0, 2000) });
    this.output.set(s.id, buf.slice(-1000));
  }

  private dispatch(sessionId: string, rec: OpRecord, timeoutMs = this.opts.commandTimeoutMs ?? 30_000): Promise<unknown> {
    const s = this.sessions.get(sessionId);
    if (!s || s.state !== "connected") return Promise.reject(new BridgeError("no_session", "No connected Studio session."));
    const cmd: Command = { id: crypto.randomUUID(), op: rec.op, args: rec.args };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.inflight.delete(cmd.id); reject(new BridgeError("timeout", `Studio did not answer "${rec.op}" within ${timeoutMs} ms.`)); }, timeoutMs);
      this.inflight.set(cmd.id, { op: rec, resolve, reject, timer });
      if (s.waiter) s.waiter(cmd); else s.queue.push(cmd);
    });
  }

  // ---------- agent side ----------
  private pickSession(id?: string): string {
    if (id) { const s = this.sessions.get(id); if (!s || s.state !== "connected") throw new BridgeError("no_session", "That Studio session is not connected."); return id; }
    const live = [...this.sessions.values()].filter((s) => s.state === "connected");
    if (live.length === 0) throw new BridgeError("no_session", "No Roblox Studio session is connected. Open Studio, enable the OpenForge plugin and pair it in OpenForge Desktop.");
    if (live.length > 1) throw new BridgeError("invalid", `Several Studio sessions are connected (${live.map((s) => `${s.id.slice(0, 8)}: ${s.studio.placeName ?? "unnamed"}`).join("; ")}); pass sessionId.`);
    return live[0]!.id;
  }

  get(id: string): OpRecord | undefined { return this.ops.get(id); }
  list(limit = 100): OpRecord[] { return [...this.ops.values()].reverse().slice(0, limit); }
  pending(): OpRecord[] { return this.list(500).filter((o) => o.state === "requested"); }

  private update(rec: OpRecord, patch: Partial<OpRecord>) {
    Object.assign(rec, patch, { updatedAt: nowIso() });
    this.opts.audit?.({ ...rec });
    this.emit("op", { ...rec });
  }

  /**
   * Submit an operation. Reads execute at once. Modify/destructive operations are held in "requested"
   * until approve()/deny(). The returned record is live: poll it with get() or wait with settle().
   */
  submit(input: { op: string; args: unknown; requester: string; sessionId?: string; projectId?: string; operationId?: string }): OpRecord {
    if (!isOp(input.op)) throw new BridgeError("invalid", `Unknown operation "${input.op}".`);
    const spec = OPS[input.op];
    const parsed = spec.args.safeParse(input.args ?? {});
    if (!parsed.success) throw new BridgeError("invalid", `Invalid arguments for ${input.op}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(args)"}: ${i.message}`).join("; ")}`);
    const sessionId = this.pickSession(input.sessionId);
    const rec: OpRecord = { id: crypto.randomUUID(), sessionId, projectId: input.projectId, operationId: input.operationId, op: input.op, args: parsed.data, level: spec.level, summary: spec.summary(parsed.data), requester: input.requester, state: "requested", createdAt: nowIso(), updatedAt: nowIso() };
    this.ops.set(rec.id, rec);
    this.opts.audit?.({ ...rec }); this.emit("op", { ...rec });
    if (spec.level === "read") void this.run(rec);
    return rec;
  }

  approve(id: string): OpRecord {
    const rec = this.ops.get(id);
    if (!rec) throw new BridgeError("not_found", "Unknown operation.");
    if (rec.state !== "requested") throw new BridgeError("invalid", `Operation is ${rec.state}, not awaiting approval.`);
    this.update(rec, { state: "approved" });
    void this.run(rec);
    return rec;
  }
  deny(id: string): OpRecord {
    const rec = this.ops.get(id);
    if (!rec) throw new BridgeError("not_found", "Unknown operation.");
    if (rec.state !== "requested") throw new BridgeError("invalid", `Operation is ${rec.state}, not awaiting approval.`);
    this.update(rec, { state: "denied", error: { code: "denied", message: "Denied by the user." } });
    return rec;
  }
  cancel(id: string): OpRecord {
    const rec = this.ops.get(id);
    if (!rec) throw new BridgeError("not_found", "Unknown operation.");
    if (rec.state === "requested") this.update(rec, { state: "cancelled", error: { code: "cancelled", message: "Cancelled by the requester." } });
    return rec;
  }

  /** Resolve once the record reaches a terminal state or `ms` elapses (whichever first). */
  settle(id: string, ms: number): Promise<OpRecord> {
    const rec = this.ops.get(id);
    if (!rec) return Promise.reject(new BridgeError("not_found", "Unknown operation."));
    if (isTerminal(rec)) return Promise.resolve(rec);
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); this.off("op", onOp); resolve(rec); };
      const onOp = (r: OpRecord) => { if (r.id === id && isTerminal(r)) done(); };
      const t = setTimeout(done, ms);
      this.on("op", onOp);
    });
  }

  private async run(rec: OpRecord) {
    try {
      if (rec.op === "output.recent") {
        const n = (rec.args as { limit: number }).limit;
        this.update(rec, { state: "executed", result: { lines: (this.output.get(rec.sessionId) ?? []).slice(-n) } });
        return;
      }
      this.update(rec, { state: "executing" });
      const result = await this.dispatch(rec.sessionId, rec);
      if (rec.level === "read") { this.update(rec, { state: "executed", result }); return; }
      this.update(rec, { state: "executed", result });
      const ok = await this.verify(rec, result).catch(() => false);
      this.update(rec, { state: ok ? "verified" : "failed", verified: ok, ...(ok ? {} : { error: { code: "verification_failed", message: "The change ran, but reading it back did not confirm it." } }) });
    } catch (e) {
      const err = e instanceof BridgeError ? e : new BridgeError("plugin_error", e instanceof Error ? e.message : String(e));
      this.update(rec, { state: "failed", error: { code: err.code, message: err.message } });
    }
  }

  /** Read the change back from Studio and compare. "verified" is never set without this. */
  private async verify(rec: OpRecord, result: unknown): Promise<boolean> {
    const probe = (op: OpName, args: unknown) => this.dispatch(rec.sessionId, { ...rec, op, args });
    const a = rec.args as any;
    const join = (p: string, n: string) => (p === "game" || p === "" ? n : `${p}/${n}`);
    switch (rec.op) {
      case "instance.create": {
        const g = (await probe("instance.get", { path: join(a.parentPath, a.name) })) as any;
        return g?.className === a.className;
      }
      case "instance.setProperties": {
        const g = (await probe("instance.get", { path: a.path, properties: Object.keys(a.properties) })) as any;
        return Object.entries(a.properties).every(([k, v]) => sameValue(g?.properties?.[k], v));
      }
      case "instance.rename": {
        const parent = a.path.includes("/") ? a.path.slice(0, a.path.lastIndexOf("/")) : "game";
        return ((await probe("instance.get", { path: join(parent, a.newName) })) as any)?.name === a.newName;
      }
      case "instance.move": {
        const name = a.path.slice(a.path.lastIndexOf("/") + 1);
        return ((await probe("instance.get", { path: join(a.newParentPath, name) })) as any)?.name === name;
      }
      case "script.write": {
        const r = (await probe("script.read", { path: a.path })) as any;
        return r?.hash === fnv1a(a.source);
      }
      case "instance.delete": {
        try { await probe("instance.get", { path: a.path }); return false; } catch (e) { return e instanceof BridgeError && e.code === "not_found"; }
      }
      default: return true;
    }
    void result;
  }
}

/** Structural equality with tolerance for floats (Roblox stores single precision). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b));
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    // The plugin may report extra keys (e.g. CFrame rotation); only keys the caller specified must match.
    return kb.every((k) => ka.includes(k) && sameValue((a as any)[k], (b as any)[k]));
  }
  return a === b;
}
