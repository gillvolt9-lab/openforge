#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { openforgeHome } from "@openforge/providers";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { bootstrap } from "./bootstrap.js";

// stdout carries the MCP protocol: anything we print must go to stderr.
const { values } = parseArgs({
  options: {
    project: { type: "string" },
    allow: { type: "string" },
    init: { type: "boolean", default: false },
  },
});
const requested = values.project ?? process.env.OPENFORGE_PROJECT;
// "current" is the project last opened in the OpenForge app, so agents never need re-configuring.
const currentFile = path.join(openforgeHome(), "current-project");
const projectRoot = requested !== "current" ? requested : fs.existsSync(currentFile) ? fs.readFileSync(currentFile, "utf8").trim() : undefined;
if (requested === "current" && !projectRoot) {
  console.error("Open a project in the OpenForge app first, then start the agent again.");
  process.exit(2);
}
if (!projectRoot) {
  console.error("Usage: openforge-gateway --project <dir> [--allow read,modify] [--init]");
  process.exit(2);
}
try {
  const { server, log } = await bootstrap({ projectRoot, allow: values.allow ?? process.env.OPENFORGE_ALLOW, init: values.init, actor: "stdio-client" });
  await server.connect(new StdioServerTransport());
  console.error(`[openforge] gateway ready (stdio), project=${projectRoot}`);
  process.on("SIGINT", () => { log.close(); process.exit(0); });
} catch (err) {
  console.error(`[openforge] failed to start: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
