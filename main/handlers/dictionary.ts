import * as fs from "node:fs";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { logger } from "@glaze/core/backend";
import { boundedInteger, foldForSearch, normalizedQuery, normalizedString, normalizedStrings } from "./input.js";
import { LruCache } from "../../renderer/shared/lru.js";
import { cleanCorpusText, cleanPronunciation } from "../../renderer/shared/text.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Entry = {
  hwd: string;
  pron: string;
  pos: string;
  def: string;
  html: string;
  previewId: string | null;
  top1000: boolean;
  freqS: string | null;
  freqW: string | null;
};

// Preview illustration id embedded in entry HTML:
//   sk://fs/2.0/data/package/preview/filesystem.cff!/00247019.jpg
const PREVIEW_RE = /preview\/filesystem\.cff!\/(\d+\.jpg)/;

// --- US pronunciation audio (PRONUS, recovered from disc) -----------------
// pronus_word_lookup.txt maps disc index words (with variant/version suffixes
// like abandon1, ab1, -central1004a) to 0028xxxx.mp3 files. Headwords join via
// normalized keys: strip version tags + trailing digits, then try the
// hyphenated and spaced forms (a-posteriori -> "a posteriori").
let audioMap: Map<string, string> | null = null;

function audioKeys(word: string): string[] {
  const out = new Set<string>();
  const base = word
    .replace(/(new\d*|\d{3,}[a-z]?\d*)$/, "")
    .replace(/\d+$/, "")
    .replace(/-+$/, "");
  if (!base) return [];
  out.add(base);
  if (base.includes("-")) out.add(base.replace(/-/g, " "));
  if (/-s-/.test(base)) out.add(base.replace(/-s-/g, "'s "));
  return [...out];
}

function loadAudioMap(): Map<string, string> {
  if (audioMap) return audioMap;
  audioMap = new Map();
  const candidates = [
    path.join(__dirname, "..", "data", "audio", "pronus_word_lookup.txt"),
    path.join(__dirname, "..", "..", "data", "audio", "pronus_word_lookup.txt"),
    path.join(__dirname, "..", "..", "..", "sources", "data", "audio", "pronus_word_lookup.txt"),
    path.join(process.cwd(), "data", "audio", "pronus_word_lookup.txt"),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, "utf-8");
      for (const line of raw.split("\n")) {
        const tab = line.indexOf("\t");
        if (tab < 0) continue;
        const word = line.slice(0, tab).trim().toLowerCase();
        const file = line.slice(tab + 1).trim();
        if (!word || !file) continue;
        for (const key of audioKeys(word)) {
          if (!audioMap.has(key)) audioMap.set(key, file);
        }
      }
      logger.info("dictionary", `Audio map: ${audioMap.size} keys from ${p}`);
      break;
    } catch {
      /* try next candidate */
    }
  }
  return audioMap;
}

function audioCandidates(file: string): string[] {
  return [
    path.join(__dirname, "..", "data", "audio", "sound", file),
    path.join(__dirname, "..", "..", "data", "audio", "sound", file),
    path.join(__dirname, "..", "..", "..", "sources", "data", "audio", "sound", file),
    path.join(process.cwd(), "data", "audio", "sound", file),
  ];
}

// --- Help pages (LED help system, recovered from led_help.chm) ------------
function helpDirs(): string[] {
  return [
    path.join(__dirname, "..", "data", "help"),
    path.join(__dirname, "..", "..", "data", "help"),
    path.join(__dirname, "..", "..", "..", "sources", "data", "help"),
    path.join(process.cwd(), "data", "help"),
  ];
}

function helpDir(): string | null {
  for (const p of helpDirs()) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return p;
    } catch {
      /* try next */
    }
  }
  return null;
}

function safeHelpFile(file: string): string | null {
  const safe = (file || "").replace(/[^0-9a-zA-Z._-]/g, "");
  if (!safe || safe.includes("..") || !(safe.endsWith(".htm") || safe.endsWith(".html"))) return null;
  return safe;
}

function helpTitle(html: string, fallback: string): string {
  // Catalogue names come from <title> (succinct list label). The article
  // <h3> can be longer; both helpList and helpPage go through here.
  const m = /<title>(.*?)<\/title>/is.exec(html);
  const t = m ? cleanCorpusText(m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ")).trim() : "";
  const raw = t && !/\.(htm|html)$/i.test(t) ? t : cleanCorpusText(fallback).replace(/\.(htm|html)$/i, "");
  return raw.length > 1 ? raw[0].toUpperCase() + raw.slice(1) : raw.toUpperCase();
}

function previewOf(html: string): string | null {
  const m = PREVIEW_RE.exec(html);
  return m ? m[1] : null;
}

// Preview JPEGs live in data/images/<id>. Some were truncated by unreadable
// disc sectors at build time. We serve any file that exists and has a valid
// JPEG SOI marker — the browser renders what it can (partial images display
// rather than showing nothing). EOI-marker validation was too strict: many
// valid disc images have trailing garbage after the EOI or non-standard
// endings, and rejecting them left 191 entries with no illustration.
const imagePathCache = new Map<string, string | null>();
function findImage(id: unknown): string | null {
  if (typeof id !== "string" || id.length !== 12 || !/^\d{8}\.jpg$/i.test(id)) return null;
  const safe = id;
  const hit = imagePathCache.get(safe);
  if (hit !== undefined) return hit;
  const candidates = [
    path.join(__dirname, "..", "data", "images", safe),
    path.join(__dirname, "..", "..", "data", "images", safe),
    path.join(__dirname, "..", "..", "..", "sources", "data", "images", safe),
    path.join(process.cwd(), "data", "images", safe),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const fd = fs.openSync(p, "r");
        try {
          const head = Buffer.alloc(2);
          fs.readSync(fd, head, 0, 2, 0);
          // Only check SOI marker — browser handles partial/corrupt data gracefully.
          const ok = head[0] === 0xff && head[1] === 0xd8;
          const found = ok ? p : null;
          imagePathCache.set(safe, found);
          return found;
        } finally {
          fs.closeSync(fd);
        }
      }
    } catch {
      /* try next */
    }
  }
  imagePathCache.set(safe, null);
  return null;
}

function validPreviewId(html: string): string | null {
  const id = previewOf(html);
  return id && findImage(id) ? id : null;
}

// wordfreq can hold several rows per headword (one per sense/homograph),
// so the queries collapse them with MIN — the most frequent band wins.
// Scalar subqueries keep getEntry a single-row `.get` (no duplicate rows).
// Columns only — the queries must still provide `FROM entries e`.
const FREQ_COLS = `(SELECT MIN(s) FROM wordfreq WHERE hwd_lower = e.hwd_lower) AS freqS, (SELECT MIN(w) FROM wordfreq WHERE hwd_lower = e.hwd_lower) AS freqW`;

function freqOf(v: unknown): string | null {
  return v === "1" || v === "2" || v === "3" ? v : null;
}

function entryRow(r: unknown): Record<string, unknown> {
  return r && typeof r === "object" ? (r as Record<string, unknown>) : {};
}

function cleanEntryText(r: unknown) {
  const row = entryRow(r);
  return {
    hwd: cleanCorpusText(String(row["hwd"] ?? "")),
    pron: cleanPronunciation(String(row["pron"] ?? "")),
    pos: cleanCorpusText(String(row["pos"] ?? "")),
    def: cleanCorpusText(String(row["def"] ?? "")),
  };
}

function rowToEntry(r: unknown): Entry {
  const row = entryRow(r);
  const html = String(row["html"] ?? "");
  return {
    ...cleanEntryText(row),
    html,
    previewId: validPreviewId(html),
    // Single definition of "Top 1000": in the most frequent spoken or
    // written band. Derived from the same freq columns the badges show.
    top1000: freqOf(row["freqS"]) === "1" || freqOf(row["freqW"]) === "1",
    freqS: freqOf(row["freqS"]),
    freqW: freqOf(row["freqW"]),
  };
}

// --- SQLite (full 42,380) with JSON fallback -------------------------------

let db: DatabaseSync | null = null;
let dbFailed = false;
let jsonCache: Entry[] | null = null;
let jsonLower: string[] | null = null;
let jsonFolded: string[] | null = null;

function dbPath(): string | null {
  const candidates = [
    path.join(__dirname, "..", "data", "led_full.sqlite"),
    path.join(__dirname, "..", "..", "data", "led_full.sqlite"),
    path.join(__dirname, "..", "..", "..", "sources", "data", "led_full.sqlite"),
    path.join(process.cwd(), "data", "led_full.sqlite"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function openDb(): DatabaseSync | null {
  if (db || dbFailed) return db;
  const p = dbPath();
  if (!p) {
    dbFailed = true;
    return null;
  }
  let candidate: DatabaseSync | null = null;
  try {
    candidate = new DatabaseSync(p, { readOnly: true });
    const n = (candidate.prepare("SELECT count(*) AS n FROM entries").get() as { n: number }).n;
    db = candidate;
    logger.info("dictionary", `SQLite open: ${n} entries from ${p}`);
    return db;
  } catch (e) {
    try {
      candidate?.close();
    } catch {
      /* failed connections may already be closed */
    }
    logger.error("dictionary", `SQLite open failed: ${String(e)} — JSON fallback`);
    db = null;
    dbFailed = true;
    return null;
  }
}

function loadJson(): Entry[] {
  if (jsonCache) return jsonCache;
  const candidates = [
    path.join(__dirname, "..", "data", "led_entries.json"),
    path.join(__dirname, "..", "..", "data", "led_entries.json"),
    path.join(process.cwd(), "data", "led_entries.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, "utf-8")) as unknown;
        if (!Array.isArray(parsed)) throw new Error("entries JSON is not an array");
        // Same conversion as SQLite rows, so the fallback serves identical
        // text. rowToEntry tolerates malformed rows instead of losing the
        // whole fallback corpus to one bad entry.
        jsonCache = parsed.map((e) => rowToEntry(e));
        jsonLower = jsonCache.map((e) => e.hwd.toLowerCase());
        jsonFolded = jsonCache.map((e) => foldForSearch(e.hwd));
        logger.info("dictionary", `JSON fallback: ${jsonCache.length} entries from ${p}`);
        return jsonCache;
      }
    } catch (e) {
      logger.error("dictionary", `JSON load failed ${p}: ${String(e)}`);
    }
  }
  jsonCache = [];
  jsonLower = [];
  jsonFolded = [];
  return jsonCache;
}

function ftsQuery(q: string): string {
  // "bench press" -> '"bench"* "press"*' (prefix per token, quoted)
  const toks = q
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
  return toks.map((t) => `"${t.replace(/"/g, "")}"*`).join(" ");
}

// Short prefixes must never reach FTS ranking (see runSearchCorpus):
// thumb-typed prefixes are 1-3 characters, and a 3-letter FTS prefix
// still matches thousands of definitions ("the" hits ~20k rows) while
// ORDER BY bm25 ranks every one of them before LIMIT applies. FTS earns
// its cost at 4+ characters, once the query is specific enough to keep
// its match set small.
export const FTS_MIN_LENGTH = 4;

function searchJson(q: string, limit: number) {
  const entries = loadJson();
  const lowers = jsonLower!;
  const folds = jsonFolded!;
  if (!q) return entries.slice(0, limit).map((e, i) => searchRow({ ...e, id: i }));
  const fq = foldForSearch(q);
  const rx = wildcardRegExp(fq);
  const stems = stemCandidates(fq);
  const out: { idx: number; score: number; e: Entry }[] = [];
  for (let i = 0; i < entries.length; i++) {
    const h = lowers[i];
    const fh = folds[i];
    let score = -1;
    if (h === q || fh === fq) score = 0;
    else if (rx && rx.test(fh)) score = 1;
    else if (h.startsWith(q) || fh.startsWith(fq) || stems.some((s) => fh === s || fh.startsWith(s))) score = 2;
    else if (h.includes(q) || fh.includes(fq)) score = 3;
    else if (entries[i].def.toLowerCase().includes(q)) score = 4;
    if (score >= 0) out.push({ idx: i, score, e: entries[i] });
  }
  out.sort((a, b) => a.score - b.score || a.e.hwd.localeCompare(b.e.hwd));
  return out.slice(0, limit).map((r) => searchRow({ ...r.e, id: r.idx }));
}

type SearchHit = { id: unknown; hwd: string; pron: string; pos: string; def: string };

// One shape for every search row, so SQL and JSON fallbacks stay identical.
function searchRow(r: Record<string, unknown>): SearchHit {
  return { id: r["id"], ...cleanEntryText(r) };
}

// The corpus is read-only at runtime, so memoizing bounded amounts is safe.
// JSON-fallback results are cached too — deliberate, because openDb latches
// DB failure for the session, so the fallback is the final answer for those
// keys and caching it also skips repeated full scans.
const searchCache = new LruCache<SearchHit[]>(256);
const entryCache = new LruCache<Entry | null>(256);
const suggestCache = new LruCache<SearchHit[]>(128);

// Folded-headword index for accent-insensitive matching: the corpus is
// read-only, so folding happens in memory once (42k short strings), sorted
// by folded form so exact/prefix scans come out alphabetical. Built lazily
// on the first search that leaves page room (see runSearchCorpus).
let foldedIndex: { ids: number[]; folded: string[] } | null = null;

function foldedHeadwords(d: DatabaseSync): { ids: number[]; folded: string[] } {
  if (foldedIndex) return foldedIndex;
  const rows = d.prepare("SELECT id, hwd_lower FROM entries").all() as { id: number; hwd_lower: string }[];
  const pairs = rows.map((r) => ({ id: r.id, f: foldForSearch(r.hwd_lower) }));
  pairs.sort((a, b) => (a.f < b.f ? -1 : a.f > b.f ? 1 : a.id - b.id));
  foldedIndex = { ids: pairs.map((p) => p.id), folded: pairs.map((p) => p.f) };
  return foldedIndex;
}

// GoldenDict-style wildcards: * = any run, ? = one character, matched
// against the whole folded headword. Returns null for plain queries.
function wildcardRegExp(foldedQuery: string): RegExp | null {
  if (!foldedQuery.includes("*") && !foldedQuery.includes("?")) return null;
  const body = foldedQuery
    .split("")
    .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${body}$`);
}

// Conservative suffix stemming for single-token queries (running→run,
// studies→study). Deliberately short rule list: the inflections table covers
// irregulars, stemming only catches regular suffixation it missed.
function stemCandidates(fq: string): string[] {
  const out = new Set<string>();
  const undouble = (stem: string) =>
    stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2] ? stem.slice(0, -1) : stem;
  if (fq.endsWith("ies") && fq.length > 4) out.add(`${fq.slice(0, -3)}y`);
  if (fq.endsWith("ing") && fq.length > 5) {
    out.add(fq.slice(0, -3));
    out.add(undouble(fq.slice(0, -3)));
  }
  if (fq.endsWith("ed") && fq.length > 4) {
    out.add(fq.slice(0, -2));
    out.add(undouble(fq.slice(0, -2)));
  }
  if (fq.endsWith("es") && fq.length > 4) out.add(fq.slice(0, -2));
  if (fq.endsWith("s") && !fq.endsWith("ss") && fq.length > 3) out.add(fq.slice(0, -1));
  return [...out].filter((s) => s.length >= 3);
}

// Bounded Levenshtein (early-exits once every cell in a row exceeds max).
function editDistanceWithin(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function suggestionIds(ids: number[], foldedList: string[], fq: string, limit = 5): number[] {
  if (fq.length < 3) return [];
  const threshold = fq.length >= 5 ? 2 : 1;
  const scored: { id: number; dist: number; lenDiff: number; folded: string }[] = [];
  const seenFolded = new Set<string>();
  for (let i = 0; i < foldedList.length; i++) {
    const folded = foldedList[i];
    if (folded === fq || seenFolded.has(folded)) continue;
    const lenDiff = Math.abs(folded.length - fq.length);
    if (lenDiff > threshold) continue;
    const dist = editDistanceWithin(fq, folded, threshold);
    if (dist <= threshold) {
      seenFolded.add(folded);
      scored.push({ id: ids[i], dist, lenDiff, folded });
    }
  }
  scored.sort((x, y) => x.dist - y.dist || x.lenDiff - y.lenDiff || (x.folded < y.folded ? -1 : 1));
  return scored.slice(0, limit).map((s) => s.id);
}

function rowsByIds(d: DatabaseSync, ids: number[]): Record<string, unknown>[] {
  if (!ids.length) return [];
  const rows = d.prepare(`SELECT id, hwd, pron, pos, def FROM entries WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as Record<string, unknown>[];
  const byId = new Map(rows.map((r) => [r["id"], r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    return r ? [r] : [];
  });
}

async function runSearchCorpus(q: string, limit: number): Promise<SearchHit[]> {
  const d = openDb();
  if (!d) return searchJson(q, limit);
  try {
    if (!q) {
      return (d.prepare("SELECT id, hwd, pron, pos, def FROM entries ORDER BY hwd_lower LIMIT ?").all(limit) as Record<string, unknown>[]).map(searchRow);
    }
    // 1) exact headword
    const exact = d.prepare("SELECT id, hwd, pron, pos, def FROM entries WHERE hwd_lower = ? LIMIT ?").all(q, limit) as Record<string, unknown>[];
    // 2) headword prefix
    const pref = d.prepare("SELECT id, hwd, pron, pos, def FROM entries WHERE hwd_lower LIKE ? ESCAPE '\\' AND hwd_lower != ? ORDER BY hwd_lower LIMIT ?").all(
      q.replace(/[%_\\]/g, (c) => `\\${c}`) + "%",
      q,
      limit,
    ) as Record<string, unknown>[];
    const seen = new Set<unknown>([...exact, ...pref].map((r) => r["id"]));
    // 2b) inflected form ("went" -> go, "children" -> child): single words only
    if (exact.length + pref.length < limit && !q.includes(" ")) {
      try {
        const infl = d.prepare(
          "SELECT e.id AS id, e.hwd AS hwd, e.pron AS pron, e.pos AS pos, e.def AS def FROM inflections i JOIN entries e ON e.id = i.entry_id WHERE i.form_lower = ? LIMIT ?",
        ).all(q, limit) as Record<string, unknown>[];
        for (const r of infl) {
          if (!seen.has(r["id"])) {
            seen.add(r["id"]);
            pref.push(r);
          }
        }
      } catch {
        /* no inflections table — FTS still covers */
      }
    }
    // 2c) folded headwords: accent-insensitive exact/prefix matches and
    // wildcard patterns. Runs only while the page has room, so ordinary
    // filled searches never pay the in-memory scan.
    const collectFolded = (predicate: (folded: string) => boolean) => {
      const room = limit - exact.length - pref.length;
      if (room <= 0) return;
      const index = foldedHeadwords(d);
      const hits: number[] = [];
      for (let i = 0; i < index.folded.length && hits.length < room; i += 1) {
        if (predicate(index.folded[i]) && !seen.has(index.ids[i])) hits.push(index.ids[i]);
      }
      for (const r of rowsByIds(d, hits)) {
        seen.add(r["id"]);
        pref.push(r);
      }
    };
    if (exact.length + pref.length < limit && q) {
      try {
        const fq = foldForSearch(q);
        const rx = wildcardRegExp(fq);
        if (fq) collectFolded((fh) => (rx ? rx.test(fh) : fh.startsWith(fq)));
      } catch {
        /* folded index unavailable — SQL paths above still cover */
      }
    }
    // 2d) light suffix stemming via the same index (running -> run).
    if (exact.length + pref.length < limit && q && !q.includes(" ") && !q.includes("*") && !q.includes("?")) {
      try {
        const stems = stemCandidates(foldForSearch(q));
        if (stems.length) collectFolded((fh) => stems.some((s) => fh === s || fh.startsWith(s)));
      } catch {
        /* folded index unavailable — FTS below still covers */
      }
    }
    let rest: Record<string, unknown>[] = [];
    // FTS ranks EVERY matching document (ORDER BY bm25 ignores LIMIT), so a
    // short prefix matching thousands of definitions ("the" hits ~20k rows,
    // "tes" ~3k) costs tens of milliseconds of main-process time per
    // keystroke. Exact + prefix indexing already fills the page for short
    // queries, so FTS only earns its cost at 4+ characters while the indexed
    // hits leave most of the page empty.
    if (exact.length + pref.length < limit && q.length >= FTS_MIN_LENGTH) {
      try {
        rest = d.prepare(
          "SELECT e.id AS id, e.hwd AS hwd, e.pron AS pron, e.pos AS pos, e.def AS def FROM entries_fts f JOIN entries e ON e.id = f.rowid WHERE entries_fts MATCH ? ORDER BY bm25(entries_fts) LIMIT ?",
        ).all(ftsQuery(q), limit * 2) as Record<string, unknown>[];
      } catch {
        rest = [];
      }
      rest = rest.filter((r) => !seen.has(r["id"]));
    }
    return [...exact, ...pref, ...rest].slice(0, limit).map(searchRow);
  } catch (e) {
    logger.error("dictionary", `search failed, JSON fallback: ${String(e)}`);
    return searchJson(q, limit);
  }
}

// Device-speed telemetry: the search icon signals busy only when a load
// outlasts 300ms, so log anything that could cross that line — a user-side
// "typing feels slow" report then names the exact query instead of a guess.
const SLOW_SEARCH_MS = 250;

async function searchCorpus(q: string, limit: number): Promise<SearchHit[]> {
  const started = performance.now();
  const result = await runSearchCorpus(q, limit);
  const elapsed = performance.now() - started;
  if (elapsed >= SLOW_SEARCH_MS) {
    logger.warn("dictionary", `slow search "${q.slice(0, 32)}" limit=${limit} took ${Math.round(elapsed)}ms`);
  }
  return result;
}

// Did-you-mean candidates for zero-result searches: nearest folded
// headwords by bounded edit distance, cached per folded query.
async function runSuggest(q: string): Promise<SearchHit[]> {
  const fq = foldForSearch(q);
  if (fq.length < 3) return [];
  const cached = suggestCache.get(fq);
  if (cached) return cached;
  const d = openDb();
  if (d) {
    try {
      const index = foldedHeadwords(d);
      const out = rowsByIds(d, suggestionIds(index.ids, index.folded, fq)).map(searchRow);
      suggestCache.set(fq, out);
      return out;
    } catch (e) {
      logger.error("dictionary", `suggest failed, JSON fallback: ${String(e)}`);
    }
  }
  const entries = loadJson();
  const folds = jsonFolded ?? [];
  const out = suggestionIds(folds.map((_, i) => i), folds, fq).flatMap((id) => {
    const e = entries[id];
    return e ? [searchRow({ ...e, id })] : [];
  });
  suggestCache.set(fq, out);
  return out;
}

export const dictionaryHandlers = {
  search: async (params: { query?: unknown; limit?: unknown } | null) => {
    if (params?.limit !== undefined && params?.limit !== null && (typeof params.limit !== "number" || !Number.isFinite(params.limit))) {
      return [];
    }
    const q = normalizedQuery(params?.query);
    if (q === null) return [];
    // Paged browsing (empty/short queries walk the A-Z list) needs headroom
    // past one screen; exact/prefix paths stay index-cheap at any limit.
    const limit = boundedInteger(params?.limit, 50, 1000);
    const cacheKey = `${limit}\u0000${q}`;
    const hit = searchCache.get(cacheKey);
    if (hit) return hit;
    const result = await searchCorpus(q, limit);
    searchCache.set(cacheKey, result);
    return result;
  },

  suggest: async (params: { query?: unknown } | null) => {
    const q = normalizedQuery(params?.query);
    if (q === null) return [];
    return runSuggest(q);
  },

  getEntry: async (params: { id?: unknown; hwd?: unknown } | null) => {
    const id = typeof params?.id === "number" && Number.isSafeInteger(params.id) && params.id >= 0 ? params.id : null;
    const hwd = normalizedString(params?.hwd);
    if (id === null && !hwd) return null;
    if (params?.id !== undefined && (typeof params.id !== "number" || !Number.isSafeInteger(params.id) || params.id < 0)) return null;

    const cacheKey = id !== null ? `id:${id}` : `hwd:${hwd}`;
    const cached = entryCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const d = openDb();
    let entry: Entry | null | undefined;
    if (d) {
      try {
        const ENTRY_SELECT = `SELECT e.hwd AS hwd, e.pron AS pron, e.pos AS pos, e.def AS def, e.html AS html, ${FREQ_COLS} FROM entries e`;
        let r = id !== null
          ? d.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(id) as Record<string, unknown> | undefined
          : d.prepare(`${ENTRY_SELECT} WHERE e.hwd_lower = ? LIMIT 1`).get(hwd) as Record<string, unknown> | undefined;
        if (!r && id === null && hwd) {
          // Accent-insensitive fallback: "cafe" typed without the accent.
          try {
            const index = foldedHeadwords(d);
            const pos = index.folded.indexOf(foldForSearch(hwd));
            if (pos >= 0) r = d.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(index.ids[pos]) as Record<string, unknown> | undefined;
          } catch {
            /* folded index unavailable */
          }
        }
        entry = r ? rowToEntry(r) : null;
      } catch (e) {
        logger.error("dictionary", `getEntry failed: ${String(e)}`);
      }
    }
    if (entry === undefined) {
      const entries = loadJson();
      entry = id !== null
        ? entries[id] ?? null
        : entries.find((e) => e.hwd.toLowerCase() === hwd) ?? entries.find((e) => foldForSearch(e.hwd) === foldForSearch(hwd)) ?? null;
    }
    entryCache.set(cacheKey, entry);
    return entry;
  },

  stats: async () => {
    const d = openDb();
    if (!d) return { totalEntries: loadJson().length, totalTopics: null };
    const total = (d.prepare("SELECT count(*) AS n FROM entries").get() as { n: number }).n;
    // Topics with related words — the number the UI actually lists (the
    // Coach filters empty topics). Null when JSON1 is unavailable.
    let totalTopics: number | null = null;
    try {
      totalTopics = (d.prepare("SELECT count(*) AS n FROM topics WHERE json_array_length(related) > 0").get() as { n: number }).n;
    } catch {
      totalTopics = null;
    }
    return { totalEntries: total, totalTopics };
  },

  image: async (params: { id?: unknown } | null): Promise<string | null> => {
    // Preview JPEG extracted from the disc at build time (see findImage —
    // truncated files validate to null and are never served).
    const p = findImage(params?.id);
    if (!p) return null;
    try {
      return `data:image/jpeg;base64,${fs.readFileSync(p).toString("base64")}`;
    } catch {
      return null;
    }
  },

  audio: async (params: { hwd?: unknown } | null): Promise<string | null> => {
    // US pronunciation MP3 recovered from the disc: data/audio/sound/<file>
    const q = normalizedString(params?.hwd);
    if (!q) return null;
    const file = loadAudioMap().get(q);
    if (!file) return null;
    const safe = file.replace(/[^0-9a-zA-Z.]/g, "");
    if (!safe) return null;
    for (const p of audioCandidates(safe)) {
      try {
        if (fs.existsSync(p)) {
          const buf = fs.readFileSync(p);
          return `data:audio/mpeg;base64,${buf.toString("base64")}`;
        }
      } catch {
        /* try next */
      }
    }
    return null;
  },

  helpList: async (): Promise<{ file: string; title: string }[]> => {
    const dir = helpDir();
    if (!dir) return [];
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".htm") || f.endsWith(".html"))
        .sort()
        .map((f) => {
          try {
            const html = fs.readFileSync(path.join(dir, f), "utf-8");
            return { file: f, title: helpTitle(html, f) };
          } catch {
            return { file: f, title: f };
          }
        });
    } catch {
      return [];
    }
  },

  helpPage: async (params: { file?: unknown } | null): Promise<{ file: string; title: string; html: string } | null> => {
    const dir = helpDir();
    const safe = safeHelpFile(typeof params?.file === "string" ? params.file : "");
    if (!dir || !safe) return null;
    try {
      const raw = fs.readFileSync(path.join(dir, safe), "utf-8");
      // Title must come from the raw file — the transforms below strip
      // <head> (which holds <title>) before this string is returned.
      const title = helpTitle(raw, safe);
      let html = raw;
      // Unwrap the CD document shell (<html>/<head>/<body>): only the body
      // content is injected into the Guide sheet. This matters because the
      // Guide's CSS targets "first child" elements to kill the top gap, and
      // a surviving wrapper element would be that first child instead of the
      // article text.
      html = html.replace(/<head[\s\S]*?<\/head>/gi, "").replace(/<\/?(?:html|body)[^>]*>/gi, "");
      // Discard <img ...> tags from the old CHM. The Glaze Guide is a
      // read-only article view — inline illustrations belong with the
      // topic, not inside a running procedure. Any remaining GIF reference
      // (none on this disc) would land here too. Same for <link ...>
      // stylesheets: every page references ldocehelp.css, which isn't on
      // the disc — leaving it fires a failed request per article and risks
      // 2006 Windows styling winning over the Guide's own voice.
      html = html.replace(/<img[^>]*>/gi, "");
      html = html.replace(/<link[^>]*>/gi, "");
      // Drop the redundant leading title block every page opens with: an
      // <h3 class="helphead"> page title plus its <p class="helphead">
      // "Guide / Exercises" nav paragraphs. The Guide already shows its own
      // navigation, so this repeated heading is both duplication and the
      // visible gap above the article text. Leading whitespace-only
      // paragraphs/anchors are removed with it.
      html = html
        .replace(/^\s*<h3[^>]*class="helphead"[^>]*>[\s\S]*?<\/h3>/i, "")
        .replace(/^(?:\s|<p[^>]*class="helphead"[^>]*>[\s\S]*?<\/p>|<p[^>]*>\s*(?:&nbsp;|<a[^>]*name="[^"]*"\s*\/?>)?\s*<\/p>)+/i, "");
      // Wrap bare URLs (not already inside an <a>) so they become clickable.
      // Preceded by start-of-string, whitespace, or > (end of HTML tag) — but
      // never by " ' = or : so URLs inside href="..." are never double-linked.
      html = html.replace(/(^|[\s>])(https?:\/\/[^\s<>"']+)/gim, (_, before, url) => {
        const escaped = url.replace(/"/g, "&quot;").replace(/>/g, "&gt;").replace(/</g, "&lt;");
        return before + `<a href="${escaped}" target="_blank" rel="noopener noreferrer" class="url-link text-blue-600 hover:text-blue-800 underline">${escaped}</a>`;
      });
      // Rewrite intra-help links to a help: scheme the Guide view intercepts;
      // pages absent from the CHM surface as an honest notice client-side.
      html = html.replace(/(<a[^>]*href=")([^"#:\s]+)(#[^"]*)?("[^>]*>)/gi, (_m, pre, href, frag, post) => {
        const target = href.split("/").pop() || "";
        if (!/\.html?$/i.test(target)) return _m;
        return `${pre}help:${target}${frag || ""}${post}`;
      });
      // Every paragraph in these 2006 pages shares one tag and plays one of
      // several roles — prose, catalogue line, bold mini-heading, empty
      // anchor wrapper — so CSS cannot give them separate rhythm from the tag
      // alone. Label each role here; styles.css spaces them. Matches <p> with
      // ANY attributes: the legal notices use bare <p> and <p class="help">,
      // and an earlier version keyed only on the latter, leaving those blocks
      // unlabelled.
      html = html.replace(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi, (m: string, attrs: string, inner: string) => {
        const t = inner.trim();
        // Whitespace/nbsp-only filler carried no text; dropping it removes
        // phantom gaps between real paragraphs.
        if (!t || /^&nbsp;$/i.test(t)) return "";
        // Anchor-only wrapper: keep the target so fragment links still land,
        // drop the block so it adds no height of its own.
        if (/^<a\s+name="[^"]*"\s*><\/a>$/i.test(t)) return t;
        // attrs is the capture between <p and >, so it carries its own leading
        // space (e.g. ' class="help"'). Rebuild the tag from its parts so
        // spacing stays valid whether a class, other attrs (align=...), or
        // neither was present — <p + class="..." with no space is an
        // invalid tag name, which the bare <p> in the legal notices hits.
        const withRole = (role: string) => {
          const attrText = attrs.trim();
          const cls = /\bclass="([^"]*)"/i.exec(attrText)?.[1]?.trim() ?? "";
          const others = attrText.replace(/\s*\bclass="[^"]*"/i, "").trim();
          const classes = [cls, role].filter(Boolean).join(" ");
          return `<p${others ? ` ${others}` : ""} class="${classes}">${inner}</p>`;
        };
        // Bold spanning the whole line — a mini-heading, not a paragraph.
        if (/^<b>[^<]*<\/b>$/i.test(t)) return withRole("subhead");
        // Link-led line with no sentence punctuation — a catalogue entry, which
        // reads as a tight list. Sentences that merely start with a link fall
        // through to prose and keep the paragraph gap.
        const visible = t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        if (/^<a\s/i.test(t) && !/[.!?:]$/.test(visible) && visible.length <= 140) {
          return withRole("navline");
        }
        return m;
      });
      return { file: safe, title, html };
    } catch {
      return null;
    }
  },

  thesaurus: async (params: { hwd?: unknown } | null): Promise<{ assoc: string; gloss: string }[]> => {
    const d = openDb();
    if (!d) return [];
    try {
      const rows = d.prepare("SELECT assoc, gloss FROM thesaurus WHERE hwd_lower = ? ORDER BY assoc LIMIT 30").all(
        normalizedString(params?.hwd),
      ) as { assoc: string; gloss: string }[];
      return rows.map((r) => ({ assoc: cleanCorpusText(r.assoc), gloss: cleanCorpusText(r.gloss) }));
    } catch {
      return [];
    }
  },

  phrases: async (params: { hwd?: unknown } | null): Promise<string[]> => {
    const d = openDb();
    if (!d) return [];
    try {
      const rows = d.prepare("SELECT phrase FROM phrases WHERE hwd_lower = ? LIMIT 60").all(
        normalizedString(params?.hwd),
      ) as { phrase: string }[];
      return rows.map((r) => cleanCorpusText(r.phrase));
    } catch {
      return [];
    }
  },

  corpus: async (params: { hwd?: unknown } | null): Promise<{ source: string; sentence: string }[]> => {
    const d = openDb();
    if (!d) return [];
    try {
      // "(no examples)" placeholder rows never leave the backend — an empty
      // section reads as a bug, and the client can't tell filler from text.
      const rows = d.prepare("SELECT source, sentence FROM corpus WHERE hwd_lower = ? AND TRIM(sentence) <> '' AND TRIM(sentence) NOT LIKE '(no%' LIMIT 12").all(
        normalizedString(params?.hwd),
      ) as { source: string; sentence: string }[];
      return rows.map((r) => ({ source: cleanCorpusText(r.source), sentence: cleanCorpusText(r.sentence) }));
    } catch {
      return [];
    }
  },

  verb: async (params: { hwd?: unknown } | null): Promise<{ simple_form: string; past: string; past_part: string } | null> => {
    const d = openDb();
    if (!d) return null;
    try {
      const r = d.prepare("SELECT simple_form, past, past_part FROM verb WHERE hwd_lower = ? LIMIT 1").get(
        normalizedString(params?.hwd),
      ) as { simple_form: string; past: string; past_part: string } | undefined;
      return r
        ? { simple_form: cleanCorpusText(r.simple_form), past: cleanCorpusText(r.past), past_part: cleanCorpusText(r.past_part) }
        : null;
    } catch {
      return null;
    }
  },

  errors: async (params: { hwd?: unknown } | null): Promise<{ bad: string; good: string; info: string }[]> => {
    const d = openDb();
    if (!d) return [];
    try {
      const rows = d.prepare("SELECT bad, good, info FROM errors WHERE hwd_lower = ? LIMIT 6").all(
        normalizedString(params?.hwd),
      ) as { bad: string; good: string; info: string }[];
      return rows.map((r) => ({ bad: cleanCorpusText(r.bad), good: cleanCorpusText(r.good), info: cleanCorpusText(r.info) }));
    } catch {
      return [];
    }
  },

  topics: async (params: { query?: unknown; limit?: unknown } | null): Promise<{ topic: string; related: string[] }[]> => {
    if (params?.limit !== undefined && params?.limit !== null && (typeof params.limit !== "number" || !Number.isFinite(params.limit))) {
      return [];
    }
    const q = normalizedQuery(params?.query);
    if (q === null) return [];
    const d = openDb();
    if (!d) return [];
    const limit = boundedInteger(params?.limit, 1000, 2000);
    try {
      const rows = q
        ? (d.prepare("SELECT topic, related FROM topics WHERE topic_lower LIKE ? ESCAPE '\\' ORDER BY topic LIMIT ?").all(
            q.replace(/[%_\\]/g, (c) => `\\${c}`) + "%",
            limit,
          ) as { topic: string; related: string }[])
        : (d.prepare("SELECT topic, related FROM topics ORDER BY topic LIMIT ?").all(limit) as {
            topic: string;
            related: string;
          }[]);
      return rows.map((r) => {
        let related: string[] = [];
        try {
          const parsed: unknown = JSON.parse(r.related);
          related = Array.isArray(parsed) ? parsed.filter((word): word is string => typeof word === "string") : [];
        } catch {
          /* keep empty */
        }
        return { topic: cleanCorpusText(r.topic), related: related.map(cleanCorpusText) };
      });
    } catch {
      return [];
    }
  },

  // Related-word glosses for the Coach detail pane: one batched lookup so
  // each word shows its part of speech + short definition, not just a chip.
  topicEntries: async (params: { words?: unknown } | null): Promise<{ hwd: string; pos: string; def: string; top1000: boolean }[]> => {
    const d = openDb();
    const words = normalizedStrings(params?.words, 30);
    if (!d || words.length === 0) return [];
    try {
      const rows = d.prepare(`SELECT e.hwd_lower AS k, e.hwd AS hwd, e.pos AS pos, e.def AS def, (f.s LIKE '%1%' OR f.w LIKE '%1%') AS top1000 FROM entries e LEFT JOIN wordfreq f ON f.hwd_lower = e.hwd_lower WHERE e.hwd_lower IN (${words.map(() => "?").join(",")})`).all(
        ...words,
      ) as { k: string; hwd: string; pos: string; def: string; top1000: number }[];
      const byK = new Map<string, { k: string; hwd: string; pos: string; def: string; top1000: number }>();
      for (const r of rows) {
        const prev = byK.get(r.k);
        // Senses disagree: a word counts as Top 1000 if any sense is.
        if (!prev || (!prev.top1000 && r.top1000)) byK.set(r.k, r);
      }
      return words.flatMap((w) => {
        const r = byK.get(w);
        return r ? [{ hwd: cleanCorpusText(r.hwd), pos: cleanCorpusText(r.pos), def: cleanCorpusText(r.def), top1000: !!r.top1000 }] : [];
      });
    } catch {
      return [];
    }
  },
};
