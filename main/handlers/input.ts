export function boundedInteger(value: unknown, fallback: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.floor(value), 0), maximum);
}

export function cleanString(value: unknown): string {
  return typeof value === "string" && value.length <= 256 ? value.trim() : "";
}

export function normalizedString(value: unknown): string {
  return cleanString(value).toLowerCase();
}

export function normalizedQuery(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > 256) return null;
  return value.trim().toLowerCase();
}

// Bounded, de-duplicated word list for persisted personal data. Scanning is
// capped too, so a corrupt or hand-edited file cannot make load do unbounded
// work; the first occurrence (and its display casing) wins.
export function sanitizeWordList(values: unknown, maximum: number): string[] {
  const cap = Number.isSafeInteger(maximum) ? Math.min(Math.max(maximum, 0), 5000) : 0;
  if (!Array.isArray(values) || cap === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const scanLimit = Math.min(values.length, 10000);
  for (let i = 0; i < scanLimit && out.length < cap; i += 1) {
    const word = cleanString(values[i]);
    if (!word) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

export function normalizedStrings(values: unknown, maximum: number): string[] {
  const cap = Number.isSafeInteger(maximum) ? Math.min(Math.max(maximum, 0), 300) : 0;
  if (!Array.isArray(values) || cap === 0) return [];
  const out = new Set<string>();
  const scanLimit = Math.min(values.length, 300);
  for (let i = 0; i < scanLimit && out.size < cap; i += 1) {
    const value = normalizedString(values[i]);
    if (value && value.length <= 256) out.add(value);
  }
  return [...out];
}

// Search folding: case already handled by normalization, this additionally
// strips diacritics (NFD), maps letters NFD cannot decompose (æ, œ, ø, ß…),
// unifies curly quotes, and folds every hyphen variant + whitespace run to a
// single space — so "cafe", "CAFÉ" and "deja-vu" all match their headwords.
const FOLD_MAP: Record<string, string> = {
  æ: "ae", œ: "oe", ø: "o", ð: "d", þ: "th", ł: "l", đ: "d", ı: "i", ß: "ss",
  "’": "'", "‘": "'", "ʼ": "'",
};

export function foldForSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[æœøðþłđıß’‘ʼ]/g, (c) => FOLD_MAP[c] ?? c)
    .replace(/[-\u2010-\u2015]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function onlineDictionarySlug(value: unknown): string {
  const slug = normalizedString(value).replace(/\s+/g, "-");
  return slug.length <= 128 && slug !== "." && slug !== ".." && /^[a-z0-9'’%.-]+(?:-[a-z0-9'’%.-]+)*$/.test(slug)
    ? slug
    : "";
}
