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
};

export type ReviewMap = Record<string, ReviewState>;

const DAY_MS = 86_400_000;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
const DEFAULT_EASE = 2.5;

export function gradeCard(previous: ReviewState | undefined, grade: ReviewGrade, now = Date.now()): ReviewState {
  const base: ReviewState = previous ?? { due: now, interval: 0, ease: DEFAULT_EASE, reps: 0, lapses: 0 };
  switch (grade) {
    case "again":
      return {
        due: now + 10 * 60_000,
        interval: 0,
        ease: Math.max(MIN_EASE, base.ease - 0.2),
        reps: 0,
        lapses: base.lapses + 1,
      };
    case "hard": {
      const interval = base.reps === 0 ? 1 : Math.max(1, base.interval * 1.2);
      return { due: now + interval * DAY_MS, interval, ease: Math.max(MIN_EASE, base.ease - 0.15), reps: base.reps + 1, lapses: base.lapses };
    }
    case "good": {
      const interval = base.reps === 0 ? 1 : base.reps === 1 ? 3 : base.interval * base.ease;
      return { due: now + interval * DAY_MS, interval, ease: base.ease, reps: base.reps + 1, lapses: base.lapses };
    }
    case "easy": {
      const interval = base.reps === 0 ? 4 : base.interval * base.ease * 1.3;
      return {
        due: now + interval * DAY_MS,
        interval,
        ease: Math.min(MAX_EASE, base.ease + 0.15),
        reps: base.reps + 1,
        lapses: base.lapses,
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
    };
  }
  return out;
}

// Saved words with no review state are new cards: due immediately.
export function dueReviews(favorites: string[], reviews: ReviewMap, now = Date.now()): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of favorites) {
    const key = word.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const state = reviews[key];
    if (!state || state.due <= now) out.push(word);
  }
  return out;
}
