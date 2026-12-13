#!/usr/bin/env node
// Live test of the Studio plugin. Hosts a bridge, prints the port and pairing code, waits for a
// real Studio session and drives every operation, approving each itself. Use ONLY on a blank test
// place that contains a Folder "Workspace/OpenForgeTest". Writes results to the file given as argv[2].
import fs from "node:fs";
import { BridgeHub, BridgeServer, fnv1a } from "../packages/bridge/dist/index.js";

const out = process.argv[2] ?? "studio-live.json";
const hub = new BridgeHub({ pairingTtlMs: 30 * 60_000 });
const server = new BridgeServer(hub);
const { port } = await server.start();
const report = { port, code: hub.pairingCode().code, steps: [] };
const save = () => fs.writeFileSync(out, JSON.stringify(report, null, 2));
save();
console.log(`port=${port} code=${report.code}`);

const session = await new Promise((resolve, reject) => {
  hub.once("session", resolve);
  setTimeout(() => reject(new Error("no Studio session within 10 minutes")), 600_000).unref();
});
report.studio = session.studio;
save();

async function run(name, op, args, { expectFail = false } = {}) {
  let rec = hub.submit({ op, args, requester: "live-test" });
  if (rec.level !== "read") hub.approve(rec.id);
  rec = await hub.settle(rec.id, 30_000);
  const good = rec.state === (rec.level === "read" ? "executed" : "verified");
  report.steps.push({ name, ok: expectFail ? !good : good, state: rec.state, error: rec.error?.message });
  save();
  return rec.result;
}

const root = "Workspace/OpenForgeTest";
const info = await run("studio info", "studio.info", {});
if (!/OpenForgePluginTest|Place/i.test(info?.placeName ?? "") || info?.placeId) {
  report.aborted = `refusing to modify a place that is not the throwaway test file: ${JSON.stringify(info)}`;
} else {
  await run("explorer", "explorer.list", { path: "Workspace", depth: 1 });
  await run("create Part with typed properties", "instance.create", { parentPath: root, className: "Part", name: "Door", properties: { Anchored: true, Size: { t: "Vector3", v: [4, 8, 1] }, Color: { t: "Color3", v: "#D4A24C" }, Material: { t: "Enum", enum: "Material", name: "Wood" }, CFrame: { t: "CFrame", v: [0, 4, 0] } } });
  await run("read back properties", "instance.get", { path: `${root}/Door` });
  await run("set properties", "instance.setProperties", { path: `${root}/Door`, properties: { Transparency: 0.25, CanCollide: false } });
  await run("rename", "instance.rename", { path: `${root}/Door`, newName: "Vault" });
  await run("create Script", "instance.create", { parentPath: root, className: "Script", name: "Main" });
  const before = await run("read script", "script.read", { path: `${root}/Main` });
  await run("write script", "script.write", { path: `${root}/Main`, source: "print('héllo from OpenForge')\n", expectedHash: fnv1a(before?.source ?? "") });
  await run("stale write is refused", "script.write", { path: `${root}/Main`, source: "print(2)", expectedHash: "00000000" }, { expectFail: true });
  await run("create UI", "instance.create", { parentPath: root, className: "ScreenGui", name: "Hud" });
  await run("create TextLabel", "instance.create", { parentPath: `${root}/Hud`, className: "TextLabel", name: "Title", properties: { Text: "OpenForge", Size: { t: "UDim2", v: [0, 200, 0, 40] } } });
  await run("move", "instance.move", { path: `${root}/Vault`, newParentPath: "Workspace" });
  await run("bad property leaves nothing behind", "instance.create", { parentPath: root, className: "Part", name: "Broken", properties: { NotAProperty: 1 } }, { expectFail: true });
  await run("nothing left behind", "instance.get", { path: `${root}/Broken` }, { expectFail: true });
  await run("selection", "selection.get", {});
  await run("delete", "instance.delete", { path: "Workspace/Vault" });
  await run("output", "output.recent", { limit: 20 });
}
report.done = true;
save();
await server.stop();
process.exit(0);
