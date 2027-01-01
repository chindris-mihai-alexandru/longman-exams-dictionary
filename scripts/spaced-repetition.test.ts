import assert from "node:assert/strict";
import test from "node:test";
import { dueReviews, gradeCard, sanitizeReviews } from "../renderer/shared/spaced-repetition.ts";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

test("gradeCard schedules first reviews and repeats", () => {
  const good1 = gradeCard(undefined, "good", NOW);
  assert.equal(good1.interval, 1);
  assert.equal(good1.due, NOW + DAY);
  assert.equal(good1.reps, 1);

  const good2 = gradeCard(good1, "good", NOW);
  assert.equal(good2.interval, 3);

  const good3 = gradeCard(good2, "good", NOW);
  assert.equal(good3.interval, 3 * good2.ease);

  const easy1 = gradeCard(undefined, "easy", NOW);
  assert.equal(easy1.interval, 4);
  assert.ok(easy1.ease > 2.5);
});

test("again lapses back to a short relearn and drops ease to the floor", () => {
  const mature = gradeCard(gradeCard(undefined, "easy", NOW), "easy", NOW);
  const lapsed = gradeCard(mature, "again", NOW);
  assert.equal(lapsed.reps, 0);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.due, NOW + 10 * 60_000);
  for (let i = 0; i < 10; i++) {
    const next = gradeCard({ ...lapsed, ease: 1.35 }, "again", NOW);
    assert.ok(next.ease >= 1.3, "ease never below floor");
  }
  const hard = gradeCard(undefined, "hard", NOW);
  assert.equal(hard.interval, 1);
  assert.ok(hard.ease < 2.5);
});

test("sanitizeReviews drops corrupt entries and clamps numbers", () => {
  const clean = sanitizeReviews({
    Apple: { due: NOW + DAY, interval: 2, ease: 2.5, reps: 3, lapses: 0 },
    "": { due: 1 },
    bad: { due: "soon", interval: -4, ease: 99, reps: 1.9, lapses: Number.NaN },
    junk: "nope",
  });
  assert.deepEqual(Object.keys(clean).sort(), ["apple", "bad"]);
  assert.equal(clean.apple.due, NOW + DAY);
  assert.equal(clean.bad.due, 0);
  assert.equal(clean.bad.ease, 2.8);
  assert.equal(clean.bad.reps, 1);
  assert.deepEqual(sanitizeReviews(null), {});
  assert.deepEqual(sanitizeReviews([1, 2]), {});
});

test("dueReviews includes new and overdue words, excludes scheduled ones", () => {
  const reviews = sanitizeReviews({
    future: { due: NOW + DAY, interval: 1, ease: 2.5, reps: 1, lapses: 0 },
    overdue: { due: NOW - DAY, interval: 1, ease: 2.5, reps: 1, lapses: 0 },
  });
  assert.deepEqual(dueReviews(["Future", "new-word", "overdue", "NEW-WORD"], reviews, NOW), ["new-word", "overdue"]);
});
