import { useState } from "react";
import { api } from "../api";
import { Page, Panel, Empty, Code, useAsync } from "../ui";

export function Workspace() {
  const [dir, setDir] = useState(".");
  const [file, setFile] = useState<string>();
  const list = useAsync(() => api.listFiles(dir), [dir]);
  const content = useAsync(() => (file ? api.readFile(file) : Promise.resolve(undefined)), [file]);
  const up = dir === "." ? null : dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : ".";
  return (
    <Page title="Workspace" subtitle="Read-only project browser. Uses the same path-restricted reader agents get.">
      {list.error && <p className="mb-3 text-bad">{list.error}</p>}
      <div className="grid grid-cols-[320px_1fr] gap-4">
        <Panel title={dir}>
          {up !== null && <button className="block w-full py-1 text-left text-ink-300 hover:text-gold-400" onClick={() => setDir(up)}>↑ ..</button>}
          {list.data?.entries.map((e) => (
            <button key={e.path} className="flex w-full justify-between py-1 text-left hover:text-gold-400" onClick={() => (e.type === "dir" ? setDir(e.path) : setFile(e.path))}>
              <span>{e.type === "dir" ? "▸ " : ""}{e.path.split("/").pop()}</span><span className="text-ink-400">{e.bytes ?? ""}</span>
            </button>))}
          {list.data && list.data.entries.length === 0 && <Empty>Empty.</Empty>}
        </Panel>
        <Panel title={file ?? "File"}>
          {content.error ? <p className="text-bad">{content.error}</p> : content.data ? <Code>{content.data.content}{content.data.truncated ? "\n… truncated" : ""}</Code> : <Empty>Select a file.</Empty>}
        </Panel>
      </div>
    </Page>
  );
}
