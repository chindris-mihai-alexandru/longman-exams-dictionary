import * as fs from "node:fs";
import * as path from "node:path";
import { app, logger } from "@glaze/core/backend";
import { cleanString, sanitizeWordList } from "./input.js";

// Personal library: recent lookups + saved words, persisted under the OS
// app-data dir (never in the repo). JSON + atomic rename is plenty at this
// scale — no DB needed for two small lists. Loads are sanitized and capped
// so a corrupt or hand-edited file degrades to a bounded list, never a hang.
const MAX_HISTORY = 60;
const MAX_FAVORITES = 1000;

function file(name: string): string {
  return path.join(app.getPath("userData"), name);
}

function load(name: string, maximum: number): string[] {
  try {
    const raw = fs.readFileSync(file(name), "utf-8");
    return sanitizeWordList(JSON.parse(raw) as unknown, maximum);
  } catch (e) {
    // A missing first-run file is normal; anything else means the stored
    // list could not be read, which is worth one log line.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn("library", `load ${name} failed: ${String(e)}`);
    }
    return [];
  }
}

function save(name: string, list: string[]): void {
  try {
    const target = file(name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list), "utf-8");
    fs.renameSync(tmp, target);
  } catch (e) {
    logger.error("library", `save ${name} failed: ${String(e)}`);
  }
}

export const libraryHandlers = {
  history: async (): Promise<string[]> => load("led-history.json", MAX_HISTORY),

  historyPush: async (params: { hwd?: unknown } | null): Promise<string[]> => {
    const hwd = cleanString(params?.hwd);
    if (!hwd) return load("led-history.json", MAX_HISTORY);
    const list = [hwd, ...load("led-history.json", MAX_HISTORY).filter((x) => x.toLowerCase() !== hwd.toLowerCase())].slice(
      0,
      MAX_HISTORY,
    );
    save("led-history.json", list);
    return list;
  },

  historyClear: async (): Promise<string[]> => {
    save("led-history.json", []);
    return [];
  },

  favorites: async (): Promise<string[]> => load("led-favorites.json", MAX_FAVORITES),

  favoritesToggle: async (params: { hwd?: unknown } | null): Promise<{ saved: boolean; list: string[] }> => {
    const hwd = cleanString(params?.hwd);
    const list = load("led-favorites.json", MAX_FAVORITES);
    if (!hwd) return { saved: false, list };
    const idx = list.findIndex((x) => x.toLowerCase() === hwd.toLowerCase());
    const saved = idx >= 0;
    if (!saved) list.unshift(hwd);
    else list.splice(idx, 1);
    const bounded = list.slice(0, MAX_FAVORITES);
    save("led-favorites.json", bounded);
    return { saved: !saved, list: bounded };
  },
};
