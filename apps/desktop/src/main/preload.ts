import { contextBridge, ipcRenderer } from "electron";
import { API_METHODS, type OpenForgeApi } from "../shared/api.js";

const invoke = Object.fromEntries(API_METHODS.map((n) => [n, (...a: unknown[]) => ipcRenderer.invoke(`openforge:${n}`, ...a)]));
const api = {
  ...invoke,
  onNavigate(cb: (section: string) => void) {
    const listener = (_e: unknown, section: unknown) => { if (typeof section === "string") cb(section); };
    ipcRenderer.on("openforge:navigate", listener);
    return () => ipcRenderer.removeListener("openforge:navigate", listener);
  },
} as unknown as OpenForgeApi;
contextBridge.exposeInMainWorld("openforge", api);
