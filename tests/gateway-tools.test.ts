import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { defaultToolchain } from "@openforge/checks";
import { tmpDir } from "./helpers.js";

const hasLune = !!(await defaultToolchain().locate("lune"));

const STDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../servers/gateway/dist/stdio.js");
const spec = JSON.parse(fs.readFileSync(new URL("../examples/shop-ui.spec.json", import.meta.url), "utf8"));
const clients: Client[] = [];
afterAll(async () => { for (const c of clients) await c.close(); });

async function connect(allow: string) {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, "src"));
  const c = new Client({ name: "tool-test", version: "1.0.0" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [STDIO, "--project", root, "--init", "--allow", allow], env: { ...(process.env as Record<string, string>), OPENFORGE_STATE_DIR: tmpDir("of-st-") }, stderr: "pipe" }));
  clients.push(c);
  const call = async (name: string, args: object = {}) => {
    const r = await c.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]!.text;
    return { isError: r.isError === true, body: JSON.parse(text) };
  };
  return { root, call, c };
}

describe("gateway UI + checks + visual tools", () => {
  it("lets a connected agent steer a designed screen", async () => {
    const { call } = await connect("read");
    const r = await call("openforge_ui_design", { brief: { screen: "shop", title: "Fish Market", style: { layout: "list", corners: "sharp" }, items: [{ name: "Cod", price: 5, icon: "gem" }] } });
    expect(r.body.used).toMatchObject({ layout: "list", corners: "sharp" });
    expect(JSON.stringify(r.body.spec)).toContain("Fish Market");
    expect((await call("openforge_ui_generate", { spec: r.body.spec })).isError).toBe(false);
  });

  it("validates, generates, saves UI specs and refuses silent overwrite", async () => {
    const { root, call } = await connect("read,modify");
    const v = await call("openforge_ui_validate", { spec });
    expect(v.body).toMatchObject({ valid: true, nodeCount: 11 });
    const g = await call("openforge_ui_generate", { spec });
    expect(g.body.buildScript).toContain('Instance.new("LocalScript")');
    expect(g.body.runtimeScript).toContain("TweenService");
    const save = await call("openforge_ui_save", { name: "shop", spec });
    expect(save.body.written).toEqual([".openforge/ui/shop.spec.json", ".openforge/ui/shop.build.luau", ".openforge/ui/shop.runtime.client.luau"]);
    expect(fs.existsSync(path.join(root, ".openforge/ui/shop.build.luau"))).toBe(true);
    const again = await call("openforge_ui_save", { name: "shop", spec });
    expect(again.isError).toBe(true);
    expect(again.body.error.message).toMatch(/already exists/);
    expect((await call("openforge_ui_save", { name: "shop", spec, overwrite: true })).isError).toBe(false);
  });
  it("reports every spec problem and rejects path-like names", async () => {
    const { call } = await connect("read,modify");
    const bad = structuredClone(spec); bad.root.children[0].props.Size = "big"; bad.root.children[1].children.push({ class: "Script", name: "X" });
    const r = await call("openforge_ui_validate", { spec: bad });
    expect(r.isError).toBe(true);
    expect(r.body.error.message).toMatch(/Size[\s\S]*Script/);
    const s = await call("openforge_ui_save", { name: "../escape", spec }).catch((e) => ({ isError: true, body: String(e) }));
    expect(s.isError).toBe(true);
  });
  it("denies ui_save in read-only mode but allows validate/generate", async () => {
    const { call } = await connect("read");
    expect((await call("openforge_ui_generate", { spec })).isError).toBe(false);
    const s = await call("openforge_ui_save", { name: "x", spec });
    expect(s.body.error.code).toBe("permission_denied");
  });
  it.skipIf(!hasLune)("runs real checks through MCP", async () => {
    const { root, call } = await connect("read");
    fs.writeFileSync(path.join(root, "src", "bad.luau"), "local x = (\n");
    const r = await call("openforge_run_checks", { checks: ["luau-syntax"] });
    const res = r.body[0];
    expect(res.status).toBe("failed");
    expect(res.findings[0].file).toBe("src/bad.luau");
  });
  it("updates the visual profile and returns relevant context", async () => {
    const { call } = await connect("read,modify");
    expect((await call("openforge_visual_profile_update", { summary: "Dark charcoal, gold accents", negativeConstraints: ["neon"] })).body.version).toBe(1);
    const ctx = await call("openforge_visual_context", { request: "inventory icon" });
    expect(ctx.body).toMatchObject({ profileVersion: 1, negative: "neon" });
    expect(ctx.body.brief).toContain("gold accents");
    const gen = await call("openforge_generate_image", { prompt: "inventory icon", size: 32 });
    expect(gen.body.assets[0]).toMatchObject({ profileVersion: 1 });
    expect(gen.body.assets[0].promptSent).toContain("Project style");
  });
});
