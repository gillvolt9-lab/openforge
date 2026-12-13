import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const Prefs = z.object({
  recent: z.array(z.string()).max(10).default([]),
  theme: z.enum(["system", "dark", "light"]).default("dark"),
  activeSection: z.string().default("dashboard"),
  notifications: z.boolean().default(true),
  window: z.object({ x: z.number().optional(), y: z.number().optional(), width: z.number().min(600), height: z.number().min(400), maximized: z.boolean().default(false) }).optional(),
}).strict();
export type Prefs = z.infer<typeof Prefs>;
/** Keys the renderer is allowed to change. Recent projects and window bounds are main-process owned. */
export const RendererPrefs = z.object({ theme: Prefs.shape.theme, activeSection: Prefs.shape.activeSection, notifications: Prefs.shape.notifications }).partial().strict();

/** Small JSON preference store. Corrupt files are set aside (never silently overwritten) and defaults are used. */
export class PrefsStore {
  private cache: Prefs;
  constructor(private readonly file: string) {
    this.cache = this.load();
  }
  private load(): Prefs {
    try {
      return Prefs.parse(JSON.parse(fs.readFileSync(this.file, "utf8")));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
        try { fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`); } catch { /* best effort */ }
      }
      return Prefs.parse({});
    }
  }
  get(): Prefs { return this.cache; }
  patch(partial: Partial<Prefs>): Prefs {
    this.cache = Prefs.parse({ ...this.cache, ...partial });
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.cache, null, 2));
    fs.renameSync(`${this.file}.tmp`, this.file);
    return this.cache;
  }
}
