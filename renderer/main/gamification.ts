export type GamificationProgress = {
  count: number;
  lastDate: string;
  xp: number;
  level: number;
  seen: string[];
};

export type GamificationCue = "xp" | "streak" | "achievement";

// localStorage is user-editable, so persisted progress is untrusted input:
// coerce to bounded finite numbers, recompute level from XP (the same rule
// awardLookup uses), and normalize seen keys the way awardLookup produces
// them, so corrupt values can never surface as NaN or runaway lists.
export function sanitizeGamificationProgress(value: unknown, fallback: GamificationProgress): GamificationProgress {
  const raw =
    value && typeof value === "object" ? (value as Partial<Record<keyof GamificationProgress, unknown>>) : {};
  const boundedInt = (candidate: unknown, fallbackValue: number, maximum: number): number =>
    typeof candidate === "number" && Number.isFinite(candidate)
      ? Math.min(Math.max(Math.floor(candidate), 0), maximum)
      : fallbackValue;
  const xp = boundedInt(raw.xp, fallback.xp, 10_000_000);
  const lastDate =
    typeof raw.lastDate === "string" && !Number.isNaN(new Date(raw.lastDate).getTime())
      ? raw.lastDate
      : fallback.lastDate;
  const seen: string[] = [];
  if (Array.isArray(raw.seen)) {
    const keys = new Set<string>();
    for (const item of raw.seen.slice(-5000)) {
      if (typeof item !== "string") continue;
      const key = item.trim().toLowerCase();
      if (!key || key.length > 256 || keys.has(key)) continue;
      keys.add(key);
      seen.push(key);
    }
  }
  return {
    count: boundedInt(raw.count, fallback.count, 36_500),
    lastDate,
    xp,
    level: Math.floor(xp / 50) + 1,
    seen,
  };
}

export function awardLookup(
  previous: GamificationProgress,
  hwd: string,
  today = new Date().toDateString(),
): { progress: GamificationProgress; cue: GamificationCue; bonus: number } | null {
  const key = hwd.trim().toLowerCase();
  if (!key || previous.seen.includes(key)) return null;

  const seen = [...previous.seen, key].slice(-5000);
  const bonus = seen.length === 10 || seen.length === 50 || seen.length === 100 ? 10 : 0;
  const xp = previous.xp + 1 + bonus;
  const level = Math.floor(xp / 50) + 1;
  const gap = Math.round((new Date(today).getTime() - new Date(previous.lastDate).getTime()) / 86400000);
  const progress = {
    count: previous.lastDate !== today ? (gap === 1 ? previous.count + 1 : 1) : previous.count,
    lastDate: today,
    xp,
    level,
    seen,
  };
  const cue: GamificationCue = bonus > 0 || level > previous.level
    ? "achievement"
    : previous.lastDate !== today
      ? "streak"
      : "xp";

  return { progress, cue, bonus };
}
