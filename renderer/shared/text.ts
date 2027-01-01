// Shared plain-text cleanup for recovered CD-ROM corpus strings.
// Used by the backend (before IPC) and the renderer (when extracting text from
// entry HTML), so both processes decode the same way and never double-decode.

import { phoneticToIpa } from "./phonetics.js";

// HTML 4.01 named character references (plus apos). Covers every named entity
// present in the corpus and Guide pages; numeric references are handled below
// for anything outside this table.
const NAMED_ENTITIES: Record<string, string> = {
  "AElig": "\u00C6",
  "Aacute": "\u00C1",
  "Acirc": "\u00C2",
  "Agrave": "\u00C0",
  "Alpha": "\u0391",
  "Aring": "\u00C5",
  "Atilde": "\u00C3",
  "Auml": "\u00C4",
  "Beta": "\u0392",
  "Ccedil": "\u00C7",
  "Chi": "\u03A7",
  "Dagger": "\u2021",
  "Delta": "\u0394",
  "ETH": "\u00D0",
  "Eacute": "\u00C9",
  "Ecirc": "\u00CA",
  "Egrave": "\u00C8",
  "Epsilon": "\u0395",
  "Eta": "\u0397",
  "Euml": "\u00CB",
  "Gamma": "\u0393",
  "Iacute": "\u00CD",
  "Icirc": "\u00CE",
  "Igrave": "\u00CC",
  "Iota": "\u0399",
  "Iuml": "\u00CF",
  "Kappa": "\u039A",
  "Lambda": "\u039B",
  "Mu": "\u039C",
  "Ntilde": "\u00D1",
  "Nu": "\u039D",
  "OElig": "\u0152",
  "Oacute": "\u00D3",
  "Ocirc": "\u00D4",
  "Ograve": "\u00D2",
  "Omega": "\u03A9",
  "Omicron": "\u039F",
  "Oslash": "\u00D8",
  "Otilde": "\u00D5",
  "Ouml": "\u00D6",
  "Phi": "\u03A6",
  "Pi": "\u03A0",
  "Prime": "\u2033",
  "Psi": "\u03A8",
  "Rho": "\u03A1",
  "Scaron": "\u0160",
  "Sigma": "\u03A3",
  "THORN": "\u00DE",
  "Tau": "\u03A4",
  "Theta": "\u0398",
  "Uacute": "\u00DA",
  "Ucirc": "\u00DB",
  "Ugrave": "\u00D9",
  "Upsilon": "\u03A5",
  "Uuml": "\u00DC",
  "Xi": "\u039E",
  "Yacute": "\u00DD",
  "Yuml": "\u0178",
  "Zeta": "\u0396",
  "aacute": "\u00E1",
  "acirc": "\u00E2",
  "acute": "\u00B4",
  "aelig": "\u00E6",
  "agrave": "\u00E0",
  "alefsym": "\u2135",
  "alpha": "\u03B1",
  "amp": "&",
  "and": "\u2227",
  "ang": "\u2220",
  "aring": "\u00E5",
  "asymp": "\u2248",
  "atilde": "\u00E3",
  "auml": "\u00E4",
  "bdquo": "\u201E",
  "beta": "\u03B2",
  "brvbar": "\u00A6",
  "bull": "\u2022",
  "cap": "\u2229",
  "ccedil": "\u00E7",
  "cedil": "\u00B8",
  "cent": "\u00A2",
  "chi": "\u03C7",
  "circ": "\u02C6",
  "clubs": "\u2663",
  "cong": "\u2245",
  "copy": "\u00A9",
  "crarr": "\u21B5",
  "cup": "\u222A",
  "curren": "\u00A4",
  "dArr": "\u21D3",
  "dagger": "\u2020",
  "darr": "\u2193",
  "deg": "\u00B0",
  "delta": "\u03B4",
  "diams": "\u2666",
  "divide": "\u00F7",
  "eacute": "\u00E9",
  "ecirc": "\u00EA",
  "egrave": "\u00E8",
  "empty": "\u2205",
  "emsp": "\u2003",
  "ensp": "\u2002",
  "epsilon": "\u03B5",
  "equiv": "\u2261",
  "eta": "\u03B7",
  "eth": "\u00F0",
  "euml": "\u00EB",
  "euro": "\u20AC",
  "exist": "\u2203",
  "fnof": "\u0192",
  "forall": "\u2200",
  "frac12": "\u00BD",
  "frac14": "\u00BC",
  "frac34": "\u00BE",
  "frasl": "\u2044",
  "gamma": "\u03B3",
  "ge": "\u2265",
  "gt": ">",
  "hArr": "\u21D4",
  "harr": "\u2194",
  "hearts": "\u2665",
  "hellip": "\u2026",
  "iacute": "\u00ED",
  "icirc": "\u00EE",
  "iexcl": "\u00A1",
  "igrave": "\u00EC",
  "image": "\u2111",
  "infin": "\u221E",
  "int": "\u222B",
  "iota": "\u03B9",
  "iquest": "\u00BF",
  "isin": "\u2208",
  "iuml": "\u00EF",
  "kappa": "\u03BA",
  "lArr": "\u21D0",
  "lambda": "\u03BB",
  "lang": "\u2329",
  "laquo": "\u00AB",
  "larr": "\u2190",
  "lceil": "\u2308",
  "ldquo": "\u201C",
  "le": "\u2264",
  "lfloor": "\u230A",
  "lowast": "\u2217",
  "loz": "\u25CA",
  "lrm": "\u200E",
  "lsaquo": "\u2039",
  "lsquo": "\u2018",
  "lt": "<",
  "macr": "\u00AF",
  "mdash": "\u2014",
  "micro": "\u00B5",
  "middot": "\u00B7",
  "minus": "\u2212",
  "mu": "\u03BC",
  "nabla": "\u2207",
  "nbsp": "\u00A0",
  "ndash": "\u2013",
  "ne": "\u2260",
  "ni": "\u220B",
  "not": "\u00AC",
  "notin": "\u2209",
  "nsub": "\u2284",
  "ntilde": "\u00F1",
  "nu": "\u03BD",
  "oacute": "\u00F3",
  "ocirc": "\u00F4",
  "oelig": "\u0153",
  "ograve": "\u00F2",
  "oline": "\u203E",
  "omega": "\u03C9",
  "omicron": "\u03BF",
  "oplus": "\u2295",
  "or": "\u2228",
  "ordf": "\u00AA",
  "ordm": "\u00BA",
  "oslash": "\u00F8",
  "otilde": "\u00F5",
  "otimes": "\u2297",
  "ouml": "\u00F6",
  "para": "\u00B6",
  "part": "\u2202",
  "permil": "\u2030",
  "perp": "\u22A5",
  "phi": "\u03C6",
  "pi": "\u03C0",
  "piv": "\u03D6",
  "plusmn": "\u00B1",
  "pound": "\u00A3",
  "prime": "\u2032",
  "prod": "\u220F",
  "prop": "\u221D",
  "psi": "\u03C8",
  "quot": "\"",
  "rArr": "\u21D2",
  "radic": "\u221A",
  "rang": "\u232A",
  "raquo": "\u00BB",
  "rarr": "\u2192",
  "rceil": "\u2309",
  "rdquo": "\u201D",
  "real": "\u211C",
  "reg": "\u00AE",
  "rfloor": "\u230B",
  "rho": "\u03C1",
  "rlm": "\u200F",
  "rsaquo": "\u203A",
  "rsquo": "\u2019",
  "sbquo": "\u201A",
  "scaron": "\u0161",
  "sdot": "\u22C5",
  "sect": "\u00A7",
  "shy": "\u00AD",
  "sigma": "\u03C3",
  "sigmaf": "\u03C2",
  "sim": "\u223C",
  "spades": "\u2660",
  "sub": "\u2282",
  "sube": "\u2286",
  "sum": "\u2211",
  "sup": "\u2283",
  "sup1": "\u00B9",
  "sup2": "\u00B2",
  "sup3": "\u00B3",
  "supe": "\u2287",
  "szlig": "\u00DF",
  "tau": "\u03C4",
  "there4": "\u2234",
  "theta": "\u03B8",
  "thetasym": "\u03D1",
  "thinsp": "\u2009",
  "thorn": "\u00FE",
  "tilde": "\u02DC",
  "times": "\u00D7",
  "trade": "\u2122",
  "uArr": "\u21D1",
  "uacute": "\u00FA",
  "uarr": "\u2191",
  "ucirc": "\u00FB",
  "ugrave": "\u00F9",
  "uml": "\u00A8",
  "upsih": "\u03D2",
  "upsilon": "\u03C5",
  "uuml": "\u00FC",
  "weierp": "\u2118",
  "xi": "\u03BE",
  "yacute": "\u00FD",
  "yen": "\u00A5",
  "yuml": "\u00FF",
  "zeta": "\u03B6",
  "zwj": "\u200D",
  "zwnj": "\u200C",
  "apos": "'",
};

// HTML5 allows a short legacy list of named references without the trailing
// semicolon. Restricting those avoids mangling bare ampersands ("R & D").
const LEGACY_NO_SEMI = new Set([
  "amp", "lt", "gt", "quot", "nbsp", "copy", "reg", "trade", "euro", "cent",
  "pound", "yen", "deg", "plusmn", "times", "divide", "frac12", "frac14",
  "frac34", "acute", "tilde", "macr", "brvbar", "sect", "uml", "ordf",
  "laquo", "not", "shy", "micro", "para", "middot", "cedil", "ordm",
  "raquo", "iquest", "Agrave", "Aacute", "Acirc", "Atilde", "Auml",
  "Aring", "AElig", "Ccedil", "Egrave", "Eacute", "Ecirc", "Euml",
  "Igrave", "Iacute", "Icirc", "Iuml", "ETH", "Ntilde", "Ograve",
  "Oacute", "Ocirc", "Otilde", "Ouml", "Oslash", "Ugrave", "Uacute",
  "Ucirc", "Uuml", "Yacute", "THORN", "szlig", "agrave", "aacute",
  "acirc", "atilde", "auml", "aring", "aelig", "ccedil", "egrave",
  "eacute", "ecirc", "euml", "igrave", "iacute", "icirc", "iuml",
  "eth", "ntilde", "ograve", "oacute", "ocirc", "otilde", "ouml",
  "oslash", "ugrave", "uacute", "ucirc", "uuml", "yacute", "thorn",
  "yuml", "nbsp",
]);

// Numeric references 0x80-0x9F map through Windows-1252 in the HTML standard.
const C1_REMAP: Record<number, number> = {
  0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160,
  0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153,
  0x9E: 0x017E, 0x9F: 0x0178,
};

const ENTITY_RE = /&(#(?:[0-9]+|[xX][0-9a-fA-F]+)|[A-Za-z][A-Za-z0-9]*);?/g;
const REPLACEMENT = "\uFFFD";

function numericReplacement(body: string): string {
  const hex = body[1] === "x" || body[1] === "X";
  const digits = (hex ? body.slice(2) : body.slice(1)).replace(/^0+/, "") || "0";
  // Cap length before parsing so absurd numeric references cannot overflow.
  if (digits.length > 7) return REPLACEMENT;
  const code = Number.parseInt(digits, hex ? 16 : 10);
  if (!Number.isFinite(code) || code <= 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) return REPLACEMENT;
  return String.fromCodePoint(C1_REMAP[code] ?? code);
}

// Decode HTML character references once — never loop to a fixed point, so an
// example that legitimately displays "&lt;" (stored as &amp;lt;) stays "&lt;".
export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  const decoded = input.replace(ENTITY_RE, (match, body: string) => {
    const semicolon = match.endsWith(";");
    // Numeric references decode even without the trailing semicolon; the
    // digit run is already bounded by the regex.
    if (body[0] === "#") return numericReplacement(body);
    const value = NAMED_ENTITIES[body] ?? (semicolon ? NAMED_ENTITIES[body.toLowerCase()] : undefined);
    if (value !== undefined && (semicolon || LEGACY_NO_SEMI.has(body))) return value;
    return match;
  });
  // The CD corpus escaped its custom underscore markup as &amp;lowbar;
  // (e.g. FN&amp;lowbar;discount -> FN_discount). Resolve that one token only
  // after a real decode, without general double-decoding.
  return decoded === input ? decoded : decoded.replace(/&lowbar;/gi, "_");
}

// Reverse Windows-1252 bytes that were decoded as characters, so UTF-8 text
// misread as Latin-1/CP1252 ("Â£", "cafÃ©", "â€™") becomes readable again.
const CP1252_BYTE: Record<number, number> = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
  0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
  0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
  0x017E: 0x9E, 0x0178: 0x9F,
};

function continuationByte(ch: string | undefined): number | null {
  if (ch === undefined) return null;
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x80 && cp <= 0xBF) return cp;
  return CP1252_BYTE[cp] ?? null;
}

export function repairMojibake(input: string): string {
  if (!/[ÃÂâ]/.test(input)) return input;
  let out = "";
  let i = 0;
  while (i < input.length) {
    const lead = input[i];
    if (lead === "Ã") {
      // When the 0xA0 byte of "à" (C3 A0) was normalized to a plain space,
      // keep that space — it belongs to the following word, not the character.
      if (input[i + 1] === " ") {
        out += "à";
        i += 1;
        continue;
      }
      const b = continuationByte(input[i + 1]);
      if (b !== null && (b & 0xC0) === 0x80) {
        out += String.fromCodePoint(0xC0 | (b & 0x3F));
        i += 2;
        continue;
      }
    } else if (lead === "Â") {
      // C2 xx decodes to a printable character only for xx in A0-BF. Bytes
      // 80-9F would yield C1 control characters; in this corpus those pairs
      // are phonetic-font codepoints (e.g. "neglÂžeû"), not mojibake, so the
      // Windows-1252 remap must NOT apply to the two-byte C2 lead.
      const cp = input.charCodeAt(i + 1);
      if (cp >= 0xA0 && cp <= 0xBF) {
        out += String.fromCodePoint(0x80 | (cp & 0x3F));
        i += 2;
        continue;
      }
    } else if (lead === "â") {
      const b1 = continuationByte(input[i + 1]);
      const b2 = continuationByte(input[i + 2]);
      if (b1 !== null && b2 !== null && (b1 & 0xC0) === 0x80 && (b2 & 0xC0) === 0x80) {
        out += String.fromCodePoint(0x2000 | ((b1 & 0x3F) << 6) | (b2 & 0x3F));
        i += 3;
        continue;
      }
    }
    out += lead;
    i += 1;
  }
  return out;
}

// One entry point for every plain-text corpus field crossing into the UI.
export function cleanCorpusText(input: string): string {
  return repairMojibake(decodeHtmlEntities(input));
}

// In PRON spans, "<" (escaped by the CD as &lt;) is a phonetic-font delimiter
// between pronunciations, not display text: drop it before/after decoding so
// the badge never shows "&lt;" or a stray "<". Defs genuinely describing
// angle brackets go through cleanCorpusText and keep their "<" and ">".
// Mojibake repair is deliberately skipped: the Latin-1 phonetic codepoints
// (Â, ã, ë …) are the font encoding, not UTF-8-as-Latin-1 corruption.
export function cleanPronunciation(input: string): string {
  const decoded = decodeHtmlEntities(input.replace(/&lt;/gi, ""));
  const ipa = phoneticToIpa(decoded.replace(/<(?=\s|,|$)/g, ""));
  // Four phrase entries (e.g. "duvet day") carry UI placeholder punctuation
  // ('. ". .') where a transcription should be; the CD never uses periods in
  // real pron fields, so treat those rows as having no pronunciation.
  if (ipa.includes(".")) return "";
  return ipa;
}

// First EXAMPLE blocks from entry HTML as plain text (bullet glyphs the CD
// prints before each example are stripped). Shared by the renderer Examples
// section and the Anki export so both extract identical text.
export function extractExamples(html: string, limit = 5): string[] {
  const re = /<div[^>]*class="EXAMPLE"[^>]*>(.*?)<\/div>/gs;
  const outs: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    let txt = htmlToPlainText(m[1]);
    txt = txt.replace(/^[▪■•·●\s]+/, "").trim();
    txt = txt.replace(/^▪\s*/, "").trim();
    if (txt) outs.push(txt);
    if (outs.length >= limit) break;
  }
  return outs;
}

// Strip CD markup/HTML tags and decode the remaining text for React text nodes.
export function htmlToPlainText(html: string): string {
  return cleanCorpusText(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, ""))
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
