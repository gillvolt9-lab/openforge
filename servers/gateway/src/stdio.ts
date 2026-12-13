#!/usr/bin/env node
import { parseArgs } from "node:util";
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
const projectRoot = values.project ?? process.env.OPENFORGE_PROJECT;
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
