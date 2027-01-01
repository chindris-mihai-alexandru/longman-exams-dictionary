// The 2006 CD stores pronunciations in the Longman phonetic font's legacy
// codepage: the bytes are Latin-1/CP1252 characters (";ækë"demûk") that the
// CD font rendered as IPA glyphs (ˌækəˈdemɪk). The mapping below was derived
// from the corpus anchor words and cross-checked against the Pronunciation
// Search keyboard chart recovered from the CD help images and Longman's
// official IPA key (ɪ e æ ɒ ʌ ʊ ə i u · iː ɑː ɒː ɔː uː ɜː · eɪ aɪ ɔɪ əʊ oʊ
// aʊ ɪə eə ʊə iə). Plain ASCII letters already match their IPA values.

// Multi-character diphthong spellings that must resolve before single
// characters: "o|" is the source's alternate GOAT spelling (əʊ) and "o:|"
// appears in one variant (postholder). Single "o" elsewhere is the LOT vowel.
const PHONETIC_SEQUENCES: [RegExp, string][] = [
  [/o:\|/g, "əʊ"],
  [/o\|/g, "əʊ"],
];

const PHONETIC_CHARS: Record<string, string> = {
  // Suprasegmentals
  ";": "ˌ", // secondary stress
  '"': "ˈ", // primary stress
  "'": "ˈ", // ASCII primary stress used by a few source batches
  ":": "ː", // length mark
  // Vowels
  û: "ɪ",
  ë: "ə",
  Â: "ɪ", // suffix weak vowel: -ity, -ated, -ess, -ist
  Ê: "ə", // suffix schwa: -tion, -ble, -vel, -son
  Á: "ʊ", // yod-context weak vowel: "jÁ" = /jʊ/
  ã: "ɒ",
  š: "ʌ",
  "|": "ʊ",
  é: "ɔ",
  î: "ɜ",
  ä: "ɑ",
  Å: "ŋ", // (charted with consonants)
  // Consonants
  Ø: "θ",
  Ð: "ʃ",
  ž: "ʒ",
  ó: "ɡ",
  g: "ɡ", // the CD phonetic font's g is the IPA single-story glyph
  "{": "æ",
  y: "j", // yahoo: yä:"hu: -> jɑːˈhuː
  // Bare o is the LOT vowel in the few rows not using the o| diphthong.
  o: "ɒ",
  // Three malformed variant-fragment rows use á in a reduced-vowel slot.
  á: "ə",
};

// Convert one legacy Longman phonetic string to readable IPA. Input must
// already have HTML entities decoded and the CD "<" delimiter removed.
export function phoneticToIpa(input: string): string {
  let out = input;
  for (const [re, replacement] of PHONETIC_SEQUENCES) {
    out = out.replace(re, replacement);
  }
  let mapped = "";
  for (const ch of out) {
    mapped += PHONETIC_CHARS[ch] ?? ch;
  }
  // The source puts spaces after variant commas; collapse runs so the badge
  // never shows double spaces or leading/trailing whitespace.
  return mapped.replace(/[ \t]+/g, " ").trim();
}

// The UI wraps transcriptions in slashes. Input is already cleaned IPA from
// the backend; returns "" for empty/delimiter-only rows so callers can hide
// the badge or list preview entirely.
export function pronunciationLabel(pron: string | null | undefined, maxLength?: number): string {
  let p = (pron ?? "").trim();
  if (!p) return "";
  if (maxLength && p.length > maxLength) p = p.slice(0, maxLength).trimEnd();
  return `/${p}/`;
}
