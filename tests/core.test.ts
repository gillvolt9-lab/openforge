import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EventLog, PathError, PermissionPolicy, Project, resolveInside } from "@openforge/core";
import { tmpDir } from "./helpers.js";

describe("PermissionPolicy", () => {
  it("grants read only by default", () => {
    const p = new PermissionPolicy();
    expect(p.decide("read").allowed).toBe(true);
    expect(p.decide("modify").allowed).toBe(false);
  });
  it("does not let modify imply destructive", () => {
    expect(new PermissionPolicy(["read", "modify"]).decide("destructive").allowed).toBe(false);
  });
  it("requires per-operation approval for destructive even when granted", () => {
    const p = new PermissionPolicy(["destructive"]);
    expect(p.decide("destructive")).toMatchObject({ allowed: false, needsApproval: true });
    expect(p.decide("destructive", { approved: true }).allowed).toBe(true);
  });
  it("rejects unknown levels when parsing", () => {
    expect(() => PermissionPolicy.parse("read,root")).toThrow(/Unknown permission/);
  });
});

describe("resolveInside", () => {
  const root = tmpDir();
  fs.writeFileSync(path.join(root, "a.txt"), "hi");
  fs.writeFileSync(path.join(root, ".env"), "SECRET=1");
  const outside = tmpDir("openforge-outside-");
  fs.writeFileSync(path.join(outside, "x.txt"), "outside");
  fs.symlinkSync(outside, path.join(root, "link"));

  it("resolves a normal file", () => expect(resolveInside(root, "a.txt")).toBe(path.join(root, "a.txt")));
  it("rejects .. traversal", () => expect(() => resolveInside(root, "../x")).toThrow(PathError));
  it("rejects absolute paths", () => expect(() => resolveInside(root, "/etc/passwd")).toThrow(/Absolute/));
  it("rejects symlink escapes", () => expect(() => resolveInside(root, "link/x.txt")).toThrow(/symlink/));
  it("rejects secrets", () => expect(() => resolveInside(root, ".env")).toThrow(/denied/));
  it("rejects NUL bytes", () => expect(() => resolveInside(root, "a\0.txt")).toThrow(PathError));
});

describe("Project", () => {
  it("refuses to open a directory that is not an OpenForge project", () => {
    expect(() => Project.open(tmpDir())).toThrow(/Not an OpenForge project/);
  });
  it("initialises, lists and reads", () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "src", "main.luau"), "print('hi')");
    fs.writeFileSync(path.join(root, ".env"), "SECRET=1");
    const p = Project.open(root, { init: true, name: "Demo" });
    expect(p.manifest.name).toBe("Demo");
    const names = p.listFiles(".").entries.map((e) => e.path);
    expect(names).toContain("src");
    expect(names).not.toContain(".env");
    expect(p.readFile("src/main.luau").content).toBe("print('hi')");
    expect(Project.open(root).manifest.id).toBe(p.manifest.id);
  });
  it("refuses binary files", () => {
    const root = tmpDir();
    fs.writeFileSync(path.join(root, "b.bin"), Buffer.from([1, 0, 2]));
    expect(() => Project.open(root, { init: true }).readFile("b.bin")).toThrow(/Binary/);
  });
});

describe("EventLog", () => {
  it("records operation lifecycle and redacts credentials", () => {
    const log = new EventLog(":memory:");
    log.record({ operationId: "op1", actor: "a", tool: "t", level: "modify", state: "requested", args: { apiKey: "sk-123", prompt: "x" } });
    log.record({ operationId: "op1", actor: "a", tool: "t", level: "modify", state: "executed" });
    const rows = log.list({ operationId: "op1" });
    expect(rows.map((r) => r.state)).toEqual(["executed", "requested"]);
    expect(JSON.stringify(rows)).not.toContain("sk-123");
    expect(rows[1]!.args).toEqual({ apiKey: "[redacted]", prompt: "x" });
  });
});
