/** Navigation sections, shared by the renderer, the menu and deep-link handling. */
export const SECTIONS = [
  { id: "dashboard", label: "Dashboard" }, { id: "projects", label: "Projects" }, { id: "workspace", label: "Workspace" },
  { id: "agents", label: "AI Agents" }, { id: "studio", label: "AI Studio" }, { id: "assets", label: "Asset Library" },
  { id: "ui", label: "UI Builder" }, { id: "3d", label: "3D Builder" },
  { id: "scene", label: "Scene Builder" }, { id: "animation", label: "Animation Builder" }, { id: "roblox", label: "Roblox Studio" },
  { id: "mcp", label: "MCP Servers" }, { id: "integrations", label: "Integrations" }, { id: "tasks", label: "Task Manager" },
  { id: "review", label: "Change Review" }, { id: "qa", label: "QA Center" }, { id: "settings", label: "Settings" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];
export const isSection = (s: unknown): s is SectionId => SECTIONS.some((x) => x.id === s);
