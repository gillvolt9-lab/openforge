import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { PrefsStore, RendererPrefs } from "../apps/desktop/src/main/prefs.js";
import { isTrustedSender, sanitizeForLog } from "../apps/desktop/src/main/security.js";
import { isSection, SECTIONS } from "../apps/desktop/src/shared/sections.js";
import { tmpDir } from "./helpers.js";

describe("desktop IPC security", () => {
  const trusted = { fileUrl: "file:///Applications/OpenForge.app/Contents/Resources/app.asar/out/renderer/index.html" };
  it("accepts only the app's own renderer page", () => {
    expect(isTrustedSender(`${trusted.fileUrl}#/x`, trusted)).toBe(true);
    expect(isTrustedSender("file:///tmp/evil.html", trusted)).toBe(false);
    expect(isTrustedSender("https://example.com/", trusted)).toBe(false);
    expect(isTrustedSender(undefined, trusted)).toBe(false);
  });
  it("accepts the dev server only by exact origin", () => {
    const t = { devUrl: "http://localhost:5173" };
    expect(isTrustedSender("http://localhost:5173/index.html", t)).toBe(true);
    expect(isTrustedSender("http://localhost:5174/", t)).toBe(false);
    expect(isTrustedSender("http://localhost.evil.com:5173/", t)).toBe(false);
  });
  it("sanitises crash logs of home paths and credentials", () => {
    const out = sanitizeForLog("Error at /Users/alice/Games/MyGame/x.luau using Bearer abc.DEF-123 and sk-live-ABCDEFGH12345", "/Users/alice");
    expect(out).not.toMatch(/alice|abc\.DEF|sk-live/);
    expect(out).toContain("~/Games/MyGame");
  });
});

describe("desktop preferences", () => {
  it("persists, validates, and lets the renderer change only its own keys", () => {
    const file = path.join(tmpDir(), "desktop.json");
    const s = new PrefsStore(file);
    s.patch({ theme: "light", activeSection: "studio" });
    expect(new PrefsStore(file).get()).toMatchObject({ theme: "light", activeSection: "studio", notifications: true });
    expect(() => RendererPrefs.parse({ recent: ["/etc"] })).toThrow();
    expect(() => RendererPrefs.parse({ theme: "neon" })).toThrow();
  });
  it("sets aside a corrupt file instead of overwriting it", () => {
    const dir = tmpDir(); const file = path.join(dir, "desktop.json");
    fs.writeFileSync(file, "{ nope");
    const s = new PrefsStore(file);
    expect(s.get().theme).toBe("dark");
    expect(fs.readdirSync(dir).some((f) => f.startsWith("desktop.json.corrupt-"))).toBe(true);
  });
  it("knows every navigation section and rejects unknown ones (deep links)", () => {
    expect(SECTIONS).toHaveLength(15);
    expect(isSection("settings")).toBe(true);
    expect(isSection("../../etc")).toBe(false);
  });
});

const APP = path.resolve(import.meta.dirname, "../apps/desktop/release/mac-arm64/OpenForge.app");
const exe = path.join(APP, "Contents/MacOS/OpenForge");
const gateway = path.join(APP, "Contents/Resources/app.asar.unpacked/out/gateway/stdio.mjs");
describe.skipIf(process.platform !== "darwin" || !fs.existsSync(exe))("packaged app bundle", () => {
  it("its bundled gateway runs under the app's own Electron-as-Node, exactly as the agent snippet configures it", async () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src", "a.luau"), "print(1)\n");
    const c = new Client({ name: "bundle-test", version: "1" });
    await c.connect(new StdioClientTransport({
      command: exe, args: [gateway, "--project", root, "--init", "--allow", "read"],
      env: { ...(process.env as Record<string, string>), ELECTRON_RUN_AS_NODE: "1", OPENFORGE_HOME: tmpDir("of-home-"), OPENFORGE_PROVIDERS: "/nonexistent" }, stderr: "pipe",
    }));
    try {
      expect((await c.listTools()).tools.length).toBeGreaterThanOrEqual(25);
      const r = await c.callTool({ name: "openforge_read_file", arguments: { path: "src/a.luau" } });
      expect(JSON.parse((r.content as { text: string }[])[0]!.text).content).toBe("print(1)\n");
    } finally { await c.close(); }
  }, 60_000);
  it("is ad-hoc or properly signed and verifies on disk", async () => {
    const { execFileSync } = await import("node:child_process");
    expect(() => execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", APP], { stdio: "pipe" })).not.toThrow();
  });
});
