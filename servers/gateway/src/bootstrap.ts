import path from "node:path";
import { EventLog, PermissionPolicy, Project } from "@openforge/core";
import { openforgeHome } from "@openforge/providers";
import { createGateway } from "./server.js";
import { buildWorkspace } from "./workspace.js";

export interface GatewayConfig {
  projectRoot: string;
  /** Comma list of granted permission levels. Default: read only. */
  allow?: string;
  /** Create .openforge/ if missing. */
  init?: boolean;
  actor?: string;
  /** Where the audit log lives. Default: ~/.openforge/state (or $OPENFORGE_STATE_DIR). */
  stateDir?: string;
  /** Reuse an existing log (the HTTP server shares one across requests). */
  log?: EventLog;
}

/** Wire the project, audit log, workspace services and MCP server together. */
export async function bootstrap(cfg: GatewayConfig) {
  const project = Project.open(path.resolve(cfg.projectRoot), { init: cfg.init });
  const policy = PermissionPolicy.parse(cfg.allow);
  // The audit log lives outside the project so an agent cannot read or edit it via file tools.
  const stateDir = cfg.stateDir ?? process.env.OPENFORGE_STATE_DIR ?? path.join(openforgeHome(), "state");
  const log = cfg.log ?? new EventLog(path.join(stateDir, `${project.manifest.id}.sqlite`));
  const ws = await buildWorkspace(project);
  for (const w of ws.warnings) console.error(`[openforge] provider warning: ${w}`);
  const server = createGateway({ project, policy, log, engine: ws.engine, store: ws.store, tasks: ws.tasks, profile: ws.profile, usage: ws.usage, actor: cfg.actor });
  return { project, policy, log, ...ws, server };
}
