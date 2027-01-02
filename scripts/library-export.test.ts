import assert from "node:assert/strict";
import process from "node:process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadLibraryHandlers } from "./dictionary-handler-fixture.ts";

const userData = mkdtempSync(path.join(tmpdir(), "led-userdata-"));
process.env.LED_TEST_USERDATA = userData;
writeFileSync(path.join(userData, "led-favorites.json"), JSON.stringify(["café", "gobsmacked", "notawordzz"]));

const { libraryHandlers } = await loadLibraryHandlers();

test("exportSavedToFile writes Anki TSV for resolvable saved words only", async () => {
  const target = path.join(userData, "out", "saved.tsv");
  const result = await libraryHandlers.exportSavedToFile({ path: target });
  assert.equal(result.ok, true);
  assert.equal(result.exported, 2);
  assert.equal(result.skipped, 1);
  const tsv = readFileSync(target, "utf-8");
  const lines = tsv.split("\n");
  assert.equal(lines[0], "#separator:Tab");
  assert.equal(lines[1], "#html:false");
  assert.ok(lines[2].startsWith("#tags:"));
  assert.ok(lines[3].startsWith("#columns:Word\t"));
  const cafe = lines.find((l) => l.startsWith("café\t"));
  assert.ok(cafe, "café row exported");
  assert.match(cafe!, /\t\/[^/]+\//, "pronunciation column carries IPA in slashes");
  assert.ok(lines.some((l) => l.startsWith("gobsmacked\t")));
  assert.ok(!lines.some((l) => l.startsWith("notawordzz")), "unresolvable word skipped");
  assert.ok(!tsv.includes("&amp;"), "no HTML entities in export");
});

test("exportSavedToFile rejects bad paths without writing", async () => {
  const csv = await libraryHandlers.exportSavedToFile({ path: "/tmp/x.csv" });
  assert.equal(csv.ok, false);
  assert.match(csv.error ?? "", /\.tsv/i);
  assert.equal((await libraryHandlers.exportSavedToFile({ path: 42 })).ok, false);
  assert.equal((await libraryHandlers.exportSavedToFile({ path: "" })).ok, false);
  assert.equal((await libraryHandlers.exportSavedToFile(null)).ok, false);
});

test("exportSavedToFile explains when every saved word is skipped", async () => {
  const isolatedUserData = mkdtempSync(path.join(tmpdir(), "led-export-skipped-"));
  const previousUserData = process.env.LED_TEST_USERDATA;
  process.env.LED_TEST_USERDATA = isolatedUserData;
  try {
    writeFileSync(path.join(isolatedUserData, "led-favorites.json"), JSON.stringify(["notawordzz"]));
    const result = await libraryHandlers.exportSavedToFile({
      path: path.join(isolatedUserData, "saved.tsv"),
    });
    assert.equal(result.ok, false);
    assert.equal(result.exported, 0);
    assert.equal(result.skipped, 1);
    assert.match(result.error ?? "", /could be found in the dictionary/);
  } finally {
    process.env.LED_TEST_USERDATA = previousUserData;
  }
});

test("exportSavedToFile reports unwritable paths instead of throwing", async () => {
  const blocker = path.join(userData, "blocker");
  writeFileSync(blocker, "x");
  const result = await libraryHandlers.exportSavedToFile({ path: path.join(blocker, "out.tsv") });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /could not write/);
});

test("srsGrade persists scheduling and srsAll sanitizes corrupt files", async () => {
  const before = Date.now();
  const reviews = await libraryHandlers.srsGrade({ hwd: "café", grade: "good" });
  assert.equal(reviews["café"].reps, 1);
  assert.ok(reviews["café"].due >= before + 23 * 3600_000, "good schedules ~1 day out");

  // Invalid grade is a no-op read.
  const unchanged = await libraryHandlers.srsGrade({ hwd: "café", grade: "perfect" });
  assert.deepEqual(unchanged, reviews);

  writeFileSync(path.join(userData, "led-srs.json"), "{not json");
  assert.deepEqual(await libraryHandlers.srsAll(), {});
});
