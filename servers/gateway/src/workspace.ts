import { TaskStore, UsageLedger, VisualProfile, type Project } from "@openforge/core";
import { AssetStore, GenerationEngine, MockImageProvider, MockModel3DProvider } from "@openforge/generation-engine";
import { buildProviders, defaultCredentialStore, loadProviderConfig, type CredentialStore } from "@openforge/providers";

/** Everything a project needs besides auth and audit: assets, tasks, profile, usage and providers. */
export async function buildWorkspace(project: Project, opts: { credentials?: CredentialStore; configPath?: string } = {}) {
  const store = new AssetStore(project);
  const tasks = new TaskStore(project);
  const profile = new VisualProfile(project);
  const usage = new UsageLedger(project);
  const configured = await buildProviders(loadProviderConfig(opts.configPath), opts.credentials ?? defaultCredentialStore());
  const engine = new GenerationEngine(store, { visualProfile: profile, usage, spendLimitUsdPerDay: configured.spendLimitUsdPerDay });
  // Real providers first so one becomes the default (the chosen one is registered last); mocks stay available by id.
  const ordered = [...configured.providers].sort((x, y) => Number(x.capabilities().id === configured.defaultImage) - Number(y.capabilities().id === configured.defaultImage));
  for (const p of ordered) engine.register(p, { default: true });
  engine.register(new MockImageProvider());
  engine.register(new MockModel3DProvider());
  return { store, tasks, profile, usage, engine, warnings: configured.warnings, textModels: configured.text, defaultText: configured.defaultText };
}
export type Workspace = Awaited<ReturnType<typeof buildWorkspace>>;
