import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boundedInteger, cleanString, foldForSearch, normalizedQuery, normalizedString, normalizedStrings, onlineDictionarySlug, sanitizeWordList } from "../main/handlers/input.ts";
import { loadDictionaryHandlers } from "./dictionary-handler-fixture.ts";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "..");
const dbPath = path.join(projectRoot, "data/led_full.sqlite");
const db = new DatabaseSync(dbPath, { readOnly: true });
const { dictionaryHandlers, FTS_MIN_LENGTH } = await loadDictionaryHandlers();

test("bounded result limits never become unbounded, fractional or exceed their cap", () => {
  const limit = (value: unknown) => boundedInteger(value, 50, 1000);
  const prepared = db.prepare("SELECT hwd FROM entries ORDER BY hwd_lower LIMIT ?");

  assert.equal(prepared.all(limit(-1)).length, 0);
  assert.equal(prepared.all(limit(0)).length, 0);
  assert.equal(prepared.all(limit(0.5)).length, 0);
  assert.equal(prepared.all(limit(Number.NaN)).length, 50);
  assert.equal(prepared.all(limit(Number.POSITIVE_INFINITY)).length, 50);
  assert.equal(prepared.all(limit("-1")).length, 50);
  assert.equal(prepared.all(limit(1.9)).length, 1);
  assert.equal(prepared.all(limit(50_000)).length, 1000);
});

test("zero is preserved for optional page sizes while invalid values use safe defaults", () => {
  assert.equal(boundedInteger(0, 1000, 2000), 0);
  assert.equal(boundedInteger(-8, 1000, 2000), 0);
  assert.equal(boundedInteger(null, 1000, 2000), 1000);
  assert.equal(boundedInteger("5", 1000, 2000), 1000);
});

test("normalized strings reject wrong IPC types and preserve wildcard literals safely", () => {
  assert.equal(cleanString("  GoBsmAcKeD  "), "GoBsmAcKeD");
  assert.equal(cleanString("x".repeat(257)), "");
  assert.equal(normalizedString("  GoBsmAcKeD  "), "gobsmacked");
  assert.equal(normalizedString("x".repeat(257)), "");
  assert.equal(onlineDictionarySlug(" Class A "), "class-a");
  assert.equal(onlineDictionarySlug("New\tYork"), "new-york");
  assert.equal(onlineDictionarySlug("café"), "");
  assert.equal(onlineDictionarySlug("../../etc/passwd"), "");
  assert.equal(onlineDictionarySlug("."), "");
  assert.equal(onlineDictionarySlug(".."), "");
  assert.equal(onlineDictionarySlug("a".repeat(129)), "");
  assert.equal(onlineDictionarySlug("javascript:alert(1)"), "");
  assert.equal(normalizedQuery("  GOBSMACKED "), "gobsmacked");
  assert.equal(normalizedQuery(null), "");
  assert.equal(normalizedQuery(42), null);
  assert.equal(normalizedQuery("a".repeat(257)), null);
  assert.equal(onlineDictionarySlug(42), "");
  assert.equal(normalizedString(null), "");
  assert.equal(normalizedString(42), "");
  const query = normalizedString("%_\\");
  const escaped = query.replace(/[%_\\]/g, (c) => `\\${c}`) + "%";
  assert.equal((db.prepare("SELECT count(*) AS n FROM entries WHERE hwd_lower LIKE ? ESCAPE '\\'").get(escaped) as { n: number }).n, 0);
});

test("persisted word lists are trimmed, de-duplicated case-insensitively and capped", () => {
  assert.deepEqual(sanitizeWordList("not-an-array", 10), []);
  assert.deepEqual(sanitizeWordList([" Apple ", "apple", "", "  ", 7, null, "Banana", "banana"], 10), ["Apple", "Banana"]);
  assert.deepEqual(sanitizeWordList(["x".repeat(257), "ok"], 10), ["ok"]);
  assert.deepEqual(sanitizeWordList(["a", "b", "c"], 2), ["a", "b"]);
  assert.deepEqual(sanitizeWordList(["a"], 0), []);
  assert.deepEqual(sanitizeWordList(["a"], Number.NaN), []);
});

test("word arrays ignore malformed members, deduplicate and respect SQLite parameter cap", () => {
  assert.deepEqual(normalizedStrings("ACCEPT", 30), []);
  assert.deepEqual(normalizedStrings([" ACCEPT ", null, 7, "accept", ""], 30), ["accept"]);
  const words = normalizedStrings(Array.from({ length: 150 }, (_, index) => `word-${index}`), 30);
  assert.equal(words.length, 30);
  assert.equal(normalizedStrings(Array(1_000_000).fill(""), 30).length, 0);
  assert.deepEqual(normalizedStrings(["x".repeat(257), "school"], 30), ["school"]);
  assert.deepEqual(normalizedStrings(Array(150).fill("duplicate").concat("late-word"), 2), ["duplicate", "late-word"]);
  assert.equal(normalizedStrings(Array(1_000_000).fill("duplicate").concat("late-word"), 2).length, 1);
  assert.deepEqual(normalizedStrings(["a", "b"], Number.MAX_SAFE_INTEGER), ["a", "b"]);
  assert.doesNotThrow(() => db.prepare(`SELECT hwd_lower FROM entries WHERE hwd_lower IN (${words.map(() => "?").join(",")})`).all(...words));
});

test("real corpus queries remain exact for headword/topic fixtures", () => {
  assert.equal((db.prepare("SELECT hwd FROM entries WHERE hwd_lower=? LIMIT ?").get(normalizedString(" Gobsmacked "), boundedInteger(10, 50, 1000)) as { hwd: string }).hwd, "gobsmacked");
  assert.equal((db.prepare("SELECT topic FROM topics WHERE topic_lower LIKE ? ESCAPE '\\' LIMIT ?").get(normalizedString("accept").replace(/[%_\\]/g, (c) => `\\${c}`) + "%", boundedInteger(5, 1000, 2000)) as { topic: string }).topic, "ACCEPT");
});

test("production search handler clamps negative, fractional and oversized limits on real corpus", async () => {
  assert.equal((await dictionaryHandlers.search({ query: "", limit: -1 })).length, 0);
  assert.equal((await dictionaryHandlers.search({ query: "", limit: 0 })).length, 0);
  assert.equal((await dictionaryHandlers.search({ query: "", limit: 1.5 })).length, 1);
  assert.equal((await dictionaryHandlers.search({ query: "", limit: 50_000 })).length, 1000);
  assert.equal((await dictionaryHandlers.search({ query: "gobsmacked", limit: 1 })).length, 1);
  assert.deepEqual(await dictionaryHandlers.search(null), (await dictionaryHandlers.search({ query: "", limit: 50 })).slice(0, 50));
});

test("production handlers safely handle malformed IPC payloads", async () => {
  assert.equal(await dictionaryHandlers.getEntry(null), null);
  assert.equal(await dictionaryHandlers.getEntry({ id: -1 }), null);
  assert.equal(await dictionaryHandlers.getEntry({ id: 1.5 }), null);
  assert.equal(await dictionaryHandlers.getEntry({ hwd: 42 }), null);
  assert.equal(await dictionaryHandlers.getEntry({ hwd: "gobsmacked".repeat(100) }), null);
  assert.deepEqual(await dictionaryHandlers.search({ query: "%" }), []);
  assert.deepEqual(await dictionaryHandlers.search({ query: "_" }), []);
  assert.deepEqual(await dictionaryHandlers.search({ query: 42 }), []);
  assert.deepEqual(await dictionaryHandlers.search({ query: "x".repeat(257) }), []);
  assert.deepEqual(await dictionaryHandlers.topics({ query: 42 }), []);
  assert.deepEqual(await dictionaryHandlers.topics({ query: "x".repeat(257) }), []);
  assert.equal(await dictionaryHandlers.getEntry({ id: Number.MAX_SAFE_INTEGER + 1 }), null);
  assert.equal(await dictionaryHandlers.getEntry({ id: -1, hwd: "gobsmacked" }), null);
  assert.equal((await dictionaryHandlers.getEntry({ id: 15537 }))?.hwd, "gobsmacked");
  assert.equal(await dictionaryHandlers.image(null), null);
  assert.equal(await dictionaryHandlers.image({ id: 42 }), null);
  assert.equal(await dictionaryHandlers.image({ id: "../../package.json" }), null);
  assert.equal(await dictionaryHandlers.image({ id: ".." }), null);
  assert.equal(await dictionaryHandlers.image({ id: "/etc/passwd" }), null);
  assert.equal(await dictionaryHandlers.image({ id: "00247019.jpg\\n" }), null);
  assert.equal(await dictionaryHandlers.image({ id: `${"1".repeat(1000)}.jpg` }), null);
  assert.equal(await dictionaryHandlers.audio(null), null);
  assert.deepEqual(await dictionaryHandlers.topics({ query: "accept", limit: -1 }), []);
  assert.deepEqual(await dictionaryHandlers.topics({ query: 42, limit: 1 }), []);
  assert.equal(await dictionaryHandlers.helpPage(null), null);
  assert.equal(await dictionaryHandlers.helpPage({ file: 42 }), null);
  assert.deepEqual(await dictionaryHandlers.topics(null), (await dictionaryHandlers.topics({ query: "", limit: 1000 })).slice(0, 1000));
  assert.deepEqual(await dictionaryHandlers.topicEntries({ words: "not-an-array" }), []);
  assert.deepEqual(await dictionaryHandlers.topicEntries({ words: ["ACCEPT", null, 42, "accept", ""] }), await dictionaryHandlers.topicEntries({ words: ["accept"] }));
  assert.equal(await dictionaryHandlers.helpPage(null), null);
  assert.equal(await dictionaryHandlers.helpPage({ file: 42 }), null);
});

test("repeat searches and entry lookups are served consistently from cache", async () => {
  const first = await dictionaryHandlers.search({ query: "accept", limit: 25 });
  assert.ok(first.length > 0);
  assert.deepEqual(await dictionaryHandlers.search({ query: "accept", limit: 25 }), first);
  // The same word through a different cache key (headword vs id) resolves to
  // the identical entry, proving both caches stay in sync.
  const entry = await dictionaryHandlers.getEntry({ id: 15537 });
  assert.deepEqual(await dictionaryHandlers.getEntry({ id: 15537 }), entry);
  assert.deepEqual(await dictionaryHandlers.getEntry({ hwd: "gobsmacked" }), entry);
  // Paged browsing caches per limit, so "Show more" keeps its own snapshot.
  const paged = await dictionaryHandlers.search({ query: "", limit: 150 });
  assert.deepEqual(await dictionaryHandlers.search({ query: "", limit: 150 }), paged);
});

test("warm searches stay inside an interactive latency budget", async () => {
  // A deliberate stress mix: prefixes, exact hits, multi-token FTS, an
  // inflection, a no-hit query and the A-Z page walk.
  const queries = ["acc", "accept", "gobsmacked", "take aback", "children", "zzqx", "look", "information", "the", ""];
  for (const q of queries) await dictionaryHandlers.search({ query: q, limit: 150 });
  const started = performance.now();
  for (const q of queries) await dictionaryHandlers.search({ query: q, limit: 150 });
  const elapsed = performance.now() - started;
  // Cache hits are Map lookups, so ten warm searches should cost single-digit
  // milliseconds locally; 400ms leaves generous headroom for slow CI disks
  // while still failing loudly if a regression re-runs SQL per keystroke.
  assert.ok(elapsed < 400, `ten warm searches took ${elapsed.toFixed(1)}ms — interactive budget exceeded`);
});

test("short prefix searches skip FTS ranking and stay responsive", async () => {
  assert.equal(FTS_MIN_LENGTH, 4, "FTS floor documents the typing-responsiveness contract");
  const started = performance.now();
  const singles = await dictionaryHandlers.search({ query: "g", limit: 150 });
  const elapsed = performance.now() - started;
  assert.ok(singles.length > 0, "prefix results exist for 'g'");
  assert.ok(elapsed < 400, `cold single-letter search took ${elapsed.toFixed(1)}ms — FTS ranking leaked back into short queries`);
  const doubles = await dictionaryHandlers.search({ query: "ab", limit: 150 });
  assert.ok(doubles.length > 0);
});

test("production image handler safely serves an existing real JPEG and rejects traversal", async () => {
  const candidates = db.prepare("SELECT id, html FROM entries WHERE html LIKE ? LIMIT 100").all("%preview/filesystem.cff!/%") as { id: number; html: string }[];
  let fixture: { id: number; previewId: string } | null = null;
  for (const candidate of candidates) {
    const previewId = /preview\/filesystem\.cff!\/(\d+\.jpg)/.exec(candidate.html)?.[1];
    if (previewId && existsSync(path.join(projectRoot, "data/images", previewId))) {
      fixture = { id: candidate.id, previewId };
      break;
    }
  }
  assert.ok(fixture, "fixture with a valid bundled preview should exist in corpus");
  const entry = await dictionaryHandlers.getEntry({ id: fixture.id });
  assert.equal(entry?.previewId, fixture.previewId);
  const image = await dictionaryHandlers.image({ id: fixture.previewId });
  assert.ok(image?.startsWith("data:image/jpeg;base64,"));
  assert.equal(await dictionaryHandlers.image({ id: "../../package.json" }), null);
  assert.equal(await dictionaryHandlers.image({ id: 42 }), null);
});

test("foldForSearch strips diacritics and folds punctuation/whitespace", () => {
  assert.equal(foldForSearch("café"), "cafe");
  assert.equal(foldForSearch("Déjà Vu"), "deja vu");
  assert.equal(foldForSearch("deja-vu"), "deja vu");
  assert.equal(foldForSearch("groß"), "gross");
  assert.equal(foldForSearch("Æsop’s"), "aesop's");
  assert.equal(foldForSearch("  naïve  "), "naive");
});

test("accent-insensitive and wildcard headword search find accented entries", async () => {
  const cafe = await dictionaryHandlers.search({ query: "cafe", limit: 50 });
  assert.ok(cafe.some((r) => r.hwd.toLowerCase() === "café"), "plain 'cafe' finds café");
  const deja = await dictionaryHandlers.search({ query: "deja vu", limit: 50 });
  assert.ok(deja.some((r) => r.hwd.toLowerCase() === "déjà vu"), "'deja vu' finds déjà vu");
  const wild = await dictionaryHandlers.search({ query: "caf*", limit: 50 });
  assert.ok(wild.some((r) => r.hwd.toLowerCase() === "café"), "wildcard caf* finds café");
  const entry = await dictionaryHandlers.getEntry({ hwd: "cafe" });
  assert.equal(entry?.hwd.toLowerCase(), "café");
});

test("did-you-mean suggestions and light stemming cover missed lookups", async () => {
  const suggestions = await dictionaryHandlers.suggest({ query: "gobsmaked" });
  assert.ok(suggestions.some((r) => r.hwd.toLowerCase() === "gobsmacked"), "edit-distance suggestion finds gobsmacked");
  const exampel = await dictionaryHandlers.suggest({ query: "exampel" });
  assert.equal(new Set(exampel.map((r) => foldForSearch(r.hwd))).size, exampel.length, "suggestions never repeat a homograph headword");
  assert.deepEqual(await dictionaryHandlers.suggest({ query: "ab" }), []);
  assert.deepEqual(await dictionaryHandlers.suggest({ query: 42 }), []);
  const running = await dictionaryHandlers.search({ query: "running", limit: 50 });
  assert.ok(running.some((r) => r.hwd.toLowerCase() === "run"), "stemming finds run for running");
  const studies = await dictionaryHandlers.search({ query: "studies", limit: 50 });
  assert.ok(studies.some((r) => r.hwd.toLowerCase() === "study"), "ies-stemming finds study");
});

test("stats handler counts entries and topics-with-related-words from the corpus", async () => {
  const stats = await dictionaryHandlers.stats();
  const entries = (db.prepare("SELECT count(*) AS n FROM entries").get() as { n: number }).n;
  const topics = (db.prepare("SELECT count(*) AS n FROM topics WHERE json_array_length(related) > 0").get() as { n: number }).n;
  assert.equal(stats.totalEntries, entries);
  assert.equal(stats.totalTopics, topics);
  assert.ok(topics > 0 && topics < 866, "topic count excludes empty topics");
});

test.after(() => db.close());
