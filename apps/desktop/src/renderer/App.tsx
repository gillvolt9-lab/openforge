import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { useAsync } from "./ui";
import { isSection } from "../shared/sections";
import { Dashboard } from "./pages/Dashboard";
import { Projects } from "./pages/Projects";
import { Workspace } from "./pages/Workspace";
import { Agents } from "./pages/Agents";
import { Studio } from "./pages/Studio";
import { AssetLibrary } from "./pages/AssetLibrary";
import { McpServers } from "./pages/McpServers";
import { Integrations } from "./pages/Integrations";
import { ChangeReview } from "./pages/ChangeReview";
import { QaCenter } from "./pages/QaCenter";
import { Settings } from "./pages/Settings";
import { RobloxStudio } from "./pages/RobloxStudio";
import { SceneBuilder } from "./pages/SceneBuilder";
import { AnimationBuilder } from "./pages/AnimationBuilder";
import { UiBuilder } from "./pages/UiBuilder";
import { Builder3D } from "./pages/Builder3D";
import { TaskManager } from "./pages/TaskManager";

interface NavItem { id: string; label: string; render: () => ReactNode }

const NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", render: () => <Dashboard /> },
  { id: "projects", label: "Projects", render: () => <Projects /> },
  { id: "workspace", label: "Workspace", render: () => <Workspace /> },
  { id: "agents", label: "AI Agents", render: () => <Agents /> },
  { id: "studio", label: "AI Studio", render: () => <Studio /> },
  { id: "assets", label: "Asset Library", render: () => <AssetLibrary /> },
  { id: "ui", label: "UI Builder", render: () => <UiBuilder /> },
  { id: "3d", label: "3D Builder", render: () => <Builder3D /> },
  { id: "scene", label: "Scene Builder", render: () => <SceneBuilder /> },
  { id: "animation", label: "Animation Builder", render: () => <AnimationBuilder /> },
  { id: "roblox", label: "Roblox Studio", render: () => <RobloxStudio /> },
  { id: "mcp", label: "MCP Servers", render: () => <McpServers /> },
  { id: "integrations", label: "Integrations", render: () => <Integrations /> },
  { id: "tasks", label: "Task Manager", render: () => <TaskManager /> },
  { id: "review", label: "Change Review", render: () => <ChangeReview /> },
  { id: "qa", label: "QA Center", render: () => <QaCenter /> },
  { id: "settings", label: "Settings", render: () => <Settings /> },
];

export function App() {
  const [active, setActiveRaw] = useState("dashboard");
  const version = useAsync(() => api.appInfo(), []).data?.version;
  const setActive = (id: string) => { setActiveRaw(id); void api.setPrefs({ activeSection: id }); };
  useEffect(() => {
    void api.getPrefs().then((p) => {
      document.documentElement.dataset.theme = p.theme === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : p.theme;
      if (isSection(p.activeSection)) setActiveRaw(p.activeSection);
    });
    return api.onNavigate((s) => { if (isSection(s)) setActive(s); });
  }, []);
  const current = NAV.find((n) => n.id === active) ?? NAV[0]!;
  return (
    <div className="flex h-full">
      <nav className="flex w-52 shrink-0 flex-col border-r border-ink-700 bg-ink-950" aria-label="Main">
        <div className="drag flex h-14 items-end px-4 pb-2.5 pl-20">
          <span className="text-[13px] font-semibold tracking-tight"><span className="text-gold-500">Open</span>Forge</span>
        </div>
        <ul className="flex-1 overflow-auto px-2 py-1">
          {NAV.map((n) => (
            <li key={n.id}>
              <button
                onClick={() => setActive(n.id)}
                aria-current={n.id === active ? "page" : undefined}
                className={`w-full rounded px-3 py-1.5 text-left transition-colors ${n.id === active ? "bg-ink-700 text-gold-400" : "text-ink-300 hover:bg-ink-800 hover:text-ink-100"}`}
              >{n.label}</button>
            </li>
          ))}
        </ul>
        <p className="border-t border-ink-700 px-4 py-2 text-[11px] text-ink-400">{version ? `v${version} · ` : ""}pre-release</p>
      </nav>
      <main className="min-w-0 flex-1">{current.render()}</main>
    </div>
  );
}
