// Minimal SM-2-style scheduling for Saved-word review. Pure functions only —
// persistence lives in the backend library handler (led-srs.json), the
// renderer owns due-list derivation so both sides share one grade curve.

export type ReviewGrade = "again" | "hard" | "good" | "easy";

export type ReviewState = {
  /** Epoch ms when the card becomes due again. */
  due: number;
  /** Current interval in days (0 for a lapsed/new card). */
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  /** Epoch ms of first grade (0 = unknown/legacy); drives the daily new-card cap. */
  introduced: number;
};

export type ReviewMap = Record<string, ReviewState>;

const DAY_MS = 86_400_000;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
const DEFAULT_EASE = 2.5;

export function gradeCard(previous: ReviewState | undefined, grade: ReviewGrade, now = Date.now()): ReviewState {
  const base: ReviewState = previous ?? { due: now, interval: 0, ease: DEFAULT_EASE, reps: 0, lapses: 0, introduced: now };
  const introduced = base.introduced || now;
  switch (grade) {
    case "again":
      return {
        due: now + 10 * 60_000,
        interval: 0,
        ease: Math.max(MIN_EASE, base.ease - 0.2),
        reps: 0,
        lapses: base.lapses + 1,
        introduced,
      };
    case "hard": {
      const interval = base.reps === 0 ? 1 : Math.max(1, base.interval * 1.2);
      return { due: now + interval * DAY_MS, interval, ease: Math.max(MIN_EASE, base.ease - 0.15), reps: base.reps + 1, lapses: base.lapses, introduced };
    }
    case "good": {
      const interval = base.reps === 0 ? 1 : base.reps === 1 ? 3 : base.interval * base.ease;
      return { due: now + interval * DAY_MS, interval, ease: base.ease, reps: base.reps + 1, lapses: base.lapses, introduced };
    }
    case "easy": {
      const interval = base.reps === 0 ? 4 : base.interval * base.ease * 1.3;
      return {
        due: now + interval * DAY_MS,
        interval,
        ease: Math.min(MAX_EASE, base.ease + 0.15),
        reps: base.reps + 1,
        lapses: base.lapses,
        introduced,
      };
    }
  }
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

// Persisted review state is untrusted input (like the library files): drop
// malformed entries, clamp numbers, cap the map size.
export function sanitizeReviews(value: unknown): ReviewMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: ReviewMap = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 5000);
  for (const [rawKey, rawState] of entries) {
    const key = rawKey.trim().toLowerCase();
    if (!key || key.length > 256 || out[key]) continue;
    if (!rawState || typeof rawState !== "object" || Array.isArray(rawState)) continue;
    const s = rawState as Record<string, unknown>;
    out[key] = {
      due: boundedNumber(s.due, 0, 0, 4_102_444_800_000),
      interval: boundedNumber(s.interval, 0, 0, 36_500),
      ease: boundedNumber(s.ease, DEFAULT_EASE, MIN_EASE, MAX_EASE),
      reps: Math.floor(boundedNumber(s.reps, 0, 0, 100_000)),
      lapses: Math.floor(boundedNumber(s.lapses, 0, 0, 100_000)),
      introduced: boundedNumber(s.introduced, 0, 0, 4_102_444_800_000),
    };
  }
  return out;
}

// New-card allowance per calendar day (Anki's default is 20/day): introducing
// more today only manufactures tomorrow's review backlog.
export const NEW_PER_DAY = 20;

// Session queue scope, mirroring Anki: overdue review cards first (oldest
// due first), then never-reviewed cards up to today's remaining new-card
// allowance. Saved words with no review state are the new cards.
export function reviewQueue(favorites: string[], reviews: ReviewMap, now = Date.now()): { due: string[]; fresh: string[] } {
  const today = new Date(now).toDateString();
  let introducedToday = 0;
  for (const s of Object.values(reviews)) {
    if (s.introduced && new Date(s.introduced).toDateString() === today) introducedToday++;
  }
  const freshAllowance = Math.max(0, NEW_PER_DAY - introducedToday);
  const overdue: { word: string; due: number; order: number }[] = [];
  const freshAll: string[] = [];
  const seen = new Set<string>();
  favorites.forEach((word, order) => {
    const key = word.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const state = reviews[key];
    if (!state) freshAll.push(word);
    else if (state.due <= now) overdue.push({ word, due: state.due, order });
  });
  overdue.sort((a, b) => a.due - b.due || a.order - b.order);
  return { due: overdue.map((o) => o.word), fresh: freshAll.slice(0, freshAllowance) };
}

export function dueReviews(favorites: string[], reviews: ReviewMap, now = Date.now()): string[] {
  const queue = reviewQueue(favorites, reviews, now);
  return [...queue.due, ...queue.fresh];
}
