import * as fs from "node:fs";
import * as path from "node:path";
import { app, logger } from "@glaze/core/backend";
import { cleanString, sanitizeWordList } from "./input.js";
import { dictionaryHandlers } from "./dictionary.js";
import { buildAnkiTsv } from "../../renderer/shared/anki.js";
import { extractExamples } from "../../renderer/shared/text.js";
import { gradeCard, sanitizeReviews, type ReviewGrade, type ReviewMap } from "../../renderer/shared/spaced-repetition.js";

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

function save(name: string, data: unknown): void {
  try {
    const target = file(name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), "utf-8");
    fs.renameSync(tmp, target);
  } catch (e) {
    logger.error("library", `save ${name} failed: ${String(e)}`);
  }
}

const SRS_FILE = "led-srs.json";

function loadReviews(): ReviewMap {
  try {
    return sanitizeReviews(JSON.parse(fs.readFileSync(file(SRS_FILE), "utf-8")) as unknown);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn("library", `load ${SRS_FILE} failed: ${String(e)}`);
    }
    return {};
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

  // Spaced-repetition state for Saved words (see shared/spaced-repetition).
  srsAll: async (): Promise<ReviewMap> => loadReviews(),

  srsGrade: async (params: { hwd?: unknown; grade?: unknown } | null): Promise<ReviewMap> => {
    const hwd = cleanString(params?.hwd);
    const grade = params?.grade;
    if (!hwd || (grade !== "again" && grade !== "hard" && grade !== "good" && grade !== "easy")) return loadReviews();
    const reviews = loadReviews();
    const key = hwd.toLowerCase();
    reviews[key] = gradeCard(reviews[key], grade as ReviewGrade, Date.now());
    save(SRS_FILE, reviews);
    return reviews;
  },

  // Writes Saved words as an Anki-importable TSV to a user-chosen path
  // (from the native save dialog). Words without an entry are skipped.
  exportSavedToFile: async (params: { path?: unknown } | null): Promise<{ ok: boolean; path?: string; exported: number; skipped: number; error?: string }> => {
    const target = typeof params?.path === "string" ? params.path : "";
    if (!target || target.length > 1024 || target.includes(String.fromCharCode(0)) || !/\.tsv$/i.test(target)) {
      return { ok: false, exported: 0, skipped: 0, error: "choose a filename ending in .tsv" };
    }
    const words = load("led-favorites.json", MAX_FAVORITES);
    if (words.length === 0) {
      return { ok: false, exported: 0, skipped: 0, error: "there are no saved words to export" };
    }
    const cards: { word: string; pronunciation: string; partOfSpeech: string; definition: string; example: string }[] = [];
    let skipped = 0;
    for (const w of words) {
      const e = await dictionaryHandlers.getEntry({ hwd: w });
      if (!e) { skipped += 1; continue; }
      cards.push({
        word: e.hwd,
        pronunciation: e.pron,
        partOfSpeech: e.pos,
        definition: e.def,
        example: extractExamples(e.html, 1)[0] ?? "",
      });
    }
    if (!cards.length) {
      return {
        ok: false,
        exported: 0,
        skipped,
        error: skipped > 0
          ? `none of the ${skipped} saved words could be found in the dictionary`
          : "no saved words could be exported",
      };
    }
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buildAnkiTsv(cards), "utf-8");
    } catch (e) {
      logger.error("library", `exportSavedToFile failed: ${String(e)}`);
      return { ok: false, exported: 0, skipped, error: "could not write the file" };
    }
    return { ok: true, path: target, exported: cards.length, skipped };
  },
};
