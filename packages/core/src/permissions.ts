import { PERMISSION_LEVELS, type PermissionLevel } from "@openforge/shared-types";

export interface Decision {
  allowed: boolean;
  /** True when the level needs a human approval that has not been given. */
  needsApproval: boolean;
  reason: string;
}

/**
 * Grants are explicit and never inferred: holding "modify" does NOT imply
 * "destructive" or "deployment". "read" is the only level granted by default.
 * Destructive and deployment operations additionally need a per-operation
 * approval, even when the level is granted.
 */
export class PermissionPolicy {
  readonly grants: ReadonlySet<PermissionLevel>;

  constructor(grants: Iterable<PermissionLevel> = ["read"]) {
    this.grants = new Set(grants);
  }

  static parse(csv: string | undefined): PermissionPolicy {
    if (!csv) return new PermissionPolicy();
    const parts = csv.split(",").map((s) => s.trim()).filter(Boolean);
    const bad = parts.filter((p) => !(PERMISSION_LEVELS as readonly string[]).includes(p));
    if (bad.length) throw new Error(`Unknown permission level(s): ${bad.join(", ")}`);
    return new PermissionPolicy(parts as PermissionLevel[]);
  }

  decide(level: PermissionLevel, opts: { approved?: boolean } = {}): Decision {
    if (!this.grants.has(level)) {
      return { allowed: false, needsApproval: false, reason: `Permission level "${level}" is not granted to this connection.` };
    }
    const needsApproval = level === "destructive" || level === "deployment";
    if (needsApproval && !opts.approved) {
      return { allowed: false, needsApproval: true, reason: `"${level}" operations require explicit per-operation approval.` };
    }
    return { allowed: true, needsApproval: false, reason: "granted" };
  }
}
