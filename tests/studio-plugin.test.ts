// The REAL plugin code (Core + Transport) runs under Lune and talks to the REAL bridge server.
// The DataModel is @lune/roblox, not Roblox Studio: this verifies protocol and handler logic,
// not Studio-only APIs (UI widget, Selection, ScriptEditorService, undo recording, HttpService).
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BridgeClient, BridgeHub, BridgeServer, bridgeInfoFile, fnv1a, type OpRecord } from "@openforge/bridge";
import { Project } from "@openforge/core";
import { defaultToolchain, runChecks } from "@openforge/checks";
import { tmpDir } from "./helpers.js";

const repo = path.resolve(import.meta.dirname, "..");
const tc = defaultToolchain();
const hasLune = !!(await tc.locate("lune"));
const hasRojo = !!(await tc.locate("rojo"));

describe.skipIf(!hasLune)("plugin source", () => {
  it("compiles as Luau", async () => {
    const root = tmpDir();
    fs.cpSync(path.join(repo, "integrations/roblox-plugin"), root, { recursive: true });
    const r = await runChecks(Project.open(root, { init: true }), { checks: ["luau-syntax"] });
    expect(r[0]!.findings).toEqual([]);
    expect(r[0]!.status).toBe("passed");
  });
  it.skipIf(!hasRojo)("builds into a plugin model with Rojo", async () => {
    const out = path.join(tmpDir(), "OpenForge.rbxm");
    const res = await tc.run("rojo", ["build", path.join(repo, "integrations/roblox-plugin/default.project.json"), "-o", out]);
    expect(res.code).toBe(0);
    expect(fs.statSync(out).size).toBeGreaterThan(1000);
  });
});

describe.skipIf(!hasLune)("plugin Core + Transport under Lune against the real bridge", () => {
  const hub = new BridgeHub();
  const home = tmpDir("of-lune-");
  const server = new BridgeServer(hub, { preferredPort: 0, infoFile: bridgeInfoFile(home) });
  const client = new BridgeClient(home);
  let child: ChildProcess;
  let stderr = "";

  beforeAll(async () => {
    const { port } = await server.start();
    child = spawn("lune", ["run", "integrations/roblox-plugin/run-in-lune", "--", String(port), hub.pairingCode().code], { cwd: repo });
    child.stderr!.on("data", (d) => (stderr += d));
    await new Promise<void>((resolve, reject) => {
      child.stdout!.on("data", (d) => String(d).includes("ready") && resolve());
      child.on("exit", (c) => reject(new Error(`plugin exited ${c}: ${stderr}`)));
    });
  }, 30_000);
  afterAll(async () => { child?.kill(); await server.stop(); });

  const read = (op: string, args: object = {}) => client.request(op, args, { requester: "test" });
  const change = async (op: string, args: object) => {
    const rec = await client.request(op, args, { requester: "test", waitMs: 0 });
    hub.approve(rec.id);
    return client.status(rec.id, 10_000);
  };
  const ok = (r: OpRecord) => { expect(r.error, stderr).toBeUndefined(); return r.result as any; };

  it("reads the hierarchy, selection and scripts, with a matching FNV hash for non-ASCII source", async () => {
    const list = ok(await read("explorer.list", { path: "Workspace", depth: 1 }));
    expect(list.children).toEqual([{ name: "Map", className: "Folder", childCount: 0 }]);
    expect(ok(await read("selection.get")).selected).toEqual([{ path: "Workspace/Map", className: "Folder" }]);
    const script = ok(await read("script.read", { path: "ServerScriptService/Main" }));
    expect(script.source).toBe("print('héllo')");
    expect(script.hash).toBe(fnv1a("print('héllo')"));
  });
  it("creates a typed instance, verified by read-back", async () => {
    const rec = await change("instance.create", { parentPath: "Workspace/Map", className: "Part", name: "Door", properties: { Anchored: true, Size: { t: "Vector3", v: [4, 8, 1] }, Color: { t: "Color3", v: "#D4A24C" }, Material: { t: "Enum", enum: "Material", name: "Wood" }, Transparency: 0.25 } });
    expect(rec.state, JSON.stringify(rec.error)).toBe("verified");
    const got = ok(await read("instance.get", { path: "Workspace/Map/Door" }));
    expect(got.properties.Size).toEqual({ t: "Vector3", v: [4, 8, 1] });
    expect(got.properties.Color).toEqual({ t: "Color3", v: "#D4A24C" });
    expect(got.properties.Material).toEqual({ t: "Enum", enum: "Material", name: "Wood" });
  });
  it("sets properties, renames, moves and writes scripts, each verified", async () => {
    expect((await change("instance.setProperties", { path: "Workspace/Map/Door", properties: { CanCollide: false } })).state).toBe("verified");
    expect((await change("instance.rename", { path: "Workspace/Map/Door", newName: "Vault" })).state).toBe("verified");
    expect((await change("instance.move", { path: "Workspace/Map/Vault", newParentPath: "Workspace" })).state).toBe("verified");
    const hash = ok(await read("script.read", { path: "ServerScriptService/Main" })).hash;
    expect((await change("script.write", { path: "ServerScriptService/Main", source: "return 2", expectedHash: hash })).state).toBe("verified");
    expect((await change("script.write", { path: "ServerScriptService/Main", source: "return 3", expectedHash: hash })).error?.message).toMatch(/changed in Studio/);
  });
  it("leaves nothing behind when a property is invalid", async () => {
    const rec = await change("instance.create", { parentPath: "Workspace", className: "Part", name: "Broken", properties: { Anchored: true, NotAProperty: 1 } });
    expect(rec.state).toBe("failed");
    expect((await read("instance.get", { path: "Workspace/Broken" })).error?.code).toBe("not_found");
  });
  it("refuses duplicates, service changes and missing paths", async () => {
    expect((await change("instance.create", { parentPath: "Workspace", className: "Folder", name: "Map" })).error?.message).toMatch(/already exists/);
    expect((await change("instance.delete", { path: "Workspace" })).error?.message).toMatch(/Services/);
    expect((await change("instance.rename", { path: "Workspace", newName: "X" })).state).toBe("failed");
    expect((await read("instance.get", { path: "Workspace/Nope" })).error?.code).toBe("not_found");
  });
  it("deletes after approval, verified by absence", async () => {
    expect((await change("instance.delete", { path: "Workspace/Vault" })).state).toBe("verified");
  });
});
