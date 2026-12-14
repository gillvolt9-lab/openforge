import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { connect, connectionStatus, desktopConfigPath, disconnect } from "../apps/desktop/src/main/connect.js";
import { tmpDir } from "./helpers.js";

const server = { command: "/app/OpenForge", args: ["/app/gateway/stdio.mjs", "--project", "current", "--allow", "read"], env: { ELECTRON_RUN_AS_NODE: "1" } };
const env = (home: string) => ({ home, platform: "darwin" as const, path: path.join(home, "bin") });

describe("Claude Desktop", () => {
  it("adds our entry, keeps the others, backs up first, and removes only ours", async () => {
    const home = tmpDir();
    const file = desktopConfigPath(env(home));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const before = JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x", args: [], env: { SECRET: "keep-me" } } } });
    fs.writeFileSync(file, before);
    const state = async () => (await connectionStatus(server, env(home))).find((c) => c.id === "claude-desktop")!;
    expect((await state()).connected).toBe(false);
    await connect("claude-desktop", server, env(home));
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(after.theme).toBe("dark");
    expect(after.mcpServers.other).toEqual({ command: "x", args: [], env: { SECRET: "keep-me" } });
    expect(after.mcpServers.openforge).toEqual(server);
    expect(fs.readFileSync(`${file}.openforge-backup`, "utf8")).toBe(before);
    expect((await state()).connected).toBe(true);
    await disconnect("claude-desktop", env(home));
    expect(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).mcpServers)).not.toContain("openforge");
  });
  it("leaves a file it cannot parse alone", async () => {
    const home = tmpDir();
    const file = desktopConfigPath(env(home));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{ not json");
    await expect(connect("claude-desktop", server, env(home))).rejects.toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("{ not json");
  });
});

describe.skipIf(process.platform === "win32")("CLI agents (with a recording stand-in)", () => {
  const stub = (home: string, name: string) => {
    fs.mkdirSync(path.join(home, "bin"), { recursive: true });
    const log = path.join(home, `${name}.log`);
    fs.writeFileSync(path.join(home, "bin", name), `#!/bin/sh\necho "$@" >> "${log}"\n[ "$2" = get ] && exit 1\nexit 0\n`, { mode: 0o755 });
    return () => fs.readFileSync(log, "utf8").split("\n");
  };
  it("registers with claude for the user, name before -e", async () => {
    const home = tmpDir(); const lines = stub(home, "claude");
    await connect("claude-code", server, env(home));
    expect(lines()).toContain("mcp add --scope user openforge -e ELECTRON_RUN_AS_NODE=1 -- /app/OpenForge /app/gateway/stdio.mjs --project current --allow read");
  });
  it("registers with codex", async () => {
    const home = tmpDir(); const lines = stub(home, "codex");
    await connect("codex", server, env(home));
    expect(lines()).toContain("mcp add openforge --env ELECTRON_RUN_AS_NODE=1 -- /app/OpenForge /app/gateway/stdio.mjs --project current --allow read");
  });
});
