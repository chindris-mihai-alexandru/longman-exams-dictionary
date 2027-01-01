import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanCorpusText, cleanPronunciation, decodeHtmlEntities, extractExamples, htmlToPlainText, repairMojibake } from "../renderer/shared/text.ts";
import { buildAnkiTsv } from "../renderer/shared/anki.ts";
import { phoneticToIpa, pronunciationLabel } from "../renderer/shared/phonetics.ts";
import { loadDictionaryHandlers } from "./dictionary-handler-fixture.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { dictionaryHandlers } = await loadDictionaryHandlers();

test("decodes named, decimal and hex character references once", () => {
  assert.equal(decodeHtmlEntities("Tom &amp; Jerry"), "Tom & Jerry");
  assert.equal(decodeHtmlEntities("&lt; &gt; &quot; &apos; &nbsp;"), "< > \" ' \u00A0");
  assert.equal(decodeHtmlEntities("&copy; 2006 &reg; &Oslash; &mdash; &#8984;&#8679; &#x1F600;"), "© 2006 ® Ø — ⌘⇧ 😀");
  // HTML5 numeric-reference rules: 0, surrogates and out-of-range become U+FFFD;
  // 0x80-0x9F remap through Windows-1252.
  assert.equal(decodeHtmlEntities("&#0; &#xD800; &#x110000; &#128; &#00000000065; &AMP;"), "\uFFFD \uFFFD \uFFFD € A &");
  assert.equal(decodeHtmlEntities("&#65 &#x42 end"), "A B end");
  // Legacy semicolon-less references decode only on word boundaries.
  assert.equal(decodeHtmlEntities("a &amp b &lt c"), "a & b < c");
  assert.equal(decodeHtmlEntities("R & D, A&B, &foo;, AT&amp;T"), "R & D, A&B, &foo;, AT&T");
  // Never loop: an example showing an entity keeps its literal "&lt;".
  assert.equal(decodeHtmlEntities("write &amp;lt; for a bracket"), "write &lt; for a bracket");
  // The CD corpus's underscore markup was double-escaped as &amp;lowbar;.
  assert.equal(decodeHtmlEntities("FN&amp;lowbar;discount"), "FN_discount");
});

test("repairs UTF-8 text misdecoded as Latin-1/Windows-1252", () => {
  assert.equal(repairMojibake("about Â£200,000 at 5Â°"), "about £200,000 at 5°");
  assert.equal(repairMojibake("a cafÃ© table, MÃ¼ller, RÃ¸st, Ã lacarte"), "a café table, Müller, Røst, à lacarte");
  assert.equal(repairMojibake("itâ€™s â€œquotedâ€\u009D â€” done"), "it’s “quoted” — done");
  // Legitimate accents and the CD phonetic font's Â marker stay untouched.
  assert.equal(repairMojibake("café naïve £"), "café naïve £");
  assert.equal(repairMojibake(";æbÂs, \"æbes"), ";æbÂs, \"æbes");
  // Â + a Windows-1252 C1 glyph (ž = 0x9E) is two phonetic-font characters,
  // not a C2 9E mojibake pair (which would decode to a control character).
  assert.equal(repairMojibake("\"neglÂžeû"), "\"neglÂžeû");
  // Real corpus sentences beyond the handler's 12-row window.
  assert.equal(cleanCorpusText("around Â£200,000 perannum"), "around £200,000 perannum");
  assert.equal(cleanCorpusText("round a cafÃ© table"), "round a café table");
});

test("pronunciation converts the Longman font codepage to readable IPA", () => {
  assert.equal(cleanPronunciation(";ækë\"demûk&lt;"), "ˌækəˈdemɪk");
  assert.equal(cleanPronunciation(";wi:k\"end&lt; \"wi:kend"), "ˌwiːkˈend ˈwiːkend");
  assert.equal(cleanPronunciation(";neûÐÊn\"waûd&lt;, \"neûÐÊnwaûd"), "ˌneɪʃənˈwaɪd, ˈneɪʃənwaɪd");
  assert.equal(cleanPronunciation(";ækë\"demûk&#60;"), "ˌækəˈdemɪk");
  assert.equal(cleanPronunciation("\"neglÂžeû"), "ˈneɡlɪʒeɪ");
  assert.equal(cleanPronunciation("ë\"bûlÂti"), "əˈbɪlɪti");
  assert.equal(cleanPronunciation("\"eûbÊl"), "ˈeɪbəl");
  assert.equal(cleanPronunciation("\"æktrÂs"), "ˈæktrɪs");
  assert.equal(cleanPronunciation("\"ãkjÁpënsi"), "ˈɒkjʊpənsi");
  assert.equal(cleanPronunciation("\"æbdžekt"), "ˈæbdʒekt");
  assert.equal(cleanPronunciation("ë\"bãlûÐ"), "əˈbɒlɪʃ");
  assert.equal(cleanPronunciation("\"i:Øë"), "ˈiːθə");
  assert.equal(cleanPronunciation(";eû \"Øri:&lt;"), "ˌeɪ ˈθriː");
  assert.equal(cleanPronunciation("yä:\"hu:"), "jɑːˈhuː");
  assert.equal(cleanPronunciation("\"li:óëlaûz"), "ˈliːɡəlaɪz");
  assert.equal(cleanPronunciation("ba|t"), "baʊt");
  assert.equal(cleanPronunciation("të\"mä:të|"), "təˈmɑːtəʊ");
  assert.equal(cleanPronunciation("\"pë|st;ho:|ldë"), "ˈpəʊstˌhəʊldə");
  // Placeholder punctuation rows (phrase entries with no real transcription)
  // collapse to no pronunciation so the UI hides the badge.
  assert.equal(cleanPronunciation('á. ". .'), "");
  assert.equal(cleanPronunciation('.". .'), "");
  assert.equal(cleanPronunciation('. ".'), "");
  // Already-IPA input passes through unchanged.
  assert.equal(phoneticToIpa("ˌækəˈdemɪk"), "ˌækəˈdemɪk");
  // Slash label hides empty/delimiter-only rows and honors the preview cap.
  assert.equal(pronunciationLabel("ˌækəˈdemɪk"), "/ˌækəˈdemɪk/");
  assert.equal(pronunciationLabel(""), "");
  assert.equal(pronunciationLabel(null), "");
  assert.equal(pronunciationLabel("ˌwiːkˈend ˈwiːkend", 10), "/ˌwiːkˈend/");
  // Defs describing angle brackets are unaffected by pronunciation rules.
  assert.equal(cleanCorpusText("a pair of brackets &lt; &gt;"), "a pair of brackets < >");
});

test("every real corpus pronunciation converts to IPA with no legacy codepoints left", () => {
  const db = new DatabaseSync(path.join(projectRoot, "data/led_full.sqlite"), { readOnly: true });
  try {
    // Legacy font keys that must never survive conversion (plain ASCII letters
    // and already-valid IPA like æ/ð are intentionally not listed).
    const legacy = /[;"'|:ûëÂÊÁãšéîäÅØÐžó{á&<>]/;
    const rows = db.prepare("SELECT pron FROM entries WHERE pron IS NOT NULL AND pron <> ''").all() as { pron: string }[];
    assert.ok(rows.length > 29_000, `expected the populated-pronunciation corpus, got ${rows.length}`);
    for (const { pron } of rows) {
      const ipa = cleanPronunciation(pron);
      assert.ok(!legacy.test(ipa), `legacy key survived in ${JSON.stringify(pron)} -> ${JSON.stringify(ipa)}`);
      assert.ok(!ipa.includes("."), `placeholder period survived in ${JSON.stringify(pron)} -> ${JSON.stringify(ipa)}`);
      assert.equal(cleanPronunciation(ipa), ipa, `conversion not idempotent for ${JSON.stringify(ipa)}`);
    }
  } finally {
    db.close();
  }
});

test("extractExamples pulls first examples without CD bullet glyphs", () => {
  const html = '<div class="EXAMPLE"><span>▪</span> A sample &amp; one.</div><div class="EXAMPLE">Second  example.</div>';
  assert.deepEqual(extractExamples(html, 1), ["A sample & one."]);
  assert.deepEqual(extractExamples(html), ["A sample & one.", "Second example."]);
  assert.deepEqual(extractExamples("<p>none</p>"), []);
});

test("buildAnkiTsv emits Anki headers and sanitized tab columns", () => {
  const tsv = buildAnkiTsv([
    { word: "café", pronunciation: "ˈkæfeɪ", partOfSpeech: "noun", definition: "a coffee-house\tnote", example: "line one\nline two" },
    { word: "angle brackets", pronunciation: "", partOfSpeech: "noun", definition: "a pair < >", example: "" },
  ]);
  const lines = tsv.trimEnd().split("\n");
  assert.equal(lines[0], "#separator:Tab");
  assert.equal(lines[1], "#html:false");
  assert.equal(lines[2], "#tags:longman-saved");
  assert.ok(lines[3].startsWith("#columns:Word\t"));
  assert.equal(lines[4], "café\t/ˈkæfeɪ/\tnoun\ta coffee-house note\tline one line two");
  // (trimEnd above eats the final empty field's tab; interior rows keep theirs.)
  assert.equal(lines[5], "angle brackets\t\tnoun\ta pair < >");
  assert.ok(tsv.endsWith("\n"));
});

test("extracts plain text from CD markup and decodes entities", () => {
  assert.equal(htmlToPlainText("<?SK W?>A<?SK /W?> &amp; <?SK W?>E<?SK /W?>"), "A & E");
  assert.equal(htmlToPlainText("<!-- note --><span>FN&amp;lowbar;discount</span>&nbsp;&amp;."), "FN_discount &.");
  assert.equal(htmlToPlainText("<span>  A&amp;E  </span> <span>  B  </span>"), "A&E B");
});

test("real corpus handlers never leak entities or mojibake into plain text", async () => {
  const brackets = await dictionaryHandlers.getEntry({ hwd: "angle brackets" });
  assert.equal(brackets?.def, "a pair of brackets < > used for enclosing information");

  const academic = await dictionaryHandlers.getEntry({ hwd: "academic" });
  assert.equal(academic?.pron, "ˌækəˈdemɪk");
  assert.ok(!/[;"'|:ûëÂÊÁãšéîäÅØÐžó{á]/.test(academic?.pron ?? ""));

  const ae = await dictionaryHandlers.getEntry({ hwd: "A & E" });
  assert.ok(ae);
  assert.ok(!/&(?:amp|lt|gt|lowbar);/.test(ae.hwd + ae.pron + ae.pos + ae.def));

  const search = await dictionaryHandlers.search({ query: "angle brackets", limit: 10 });
  assert.ok(search.some((r) => r.def.includes("< >")));
  assert.ok(search.every((r) => !/&[A-Za-z]+;/.test(r.hwd + r.pron + r.pos + r.def)));

  const aptly = await dictionaryHandlers.corpus({ hwd: "aptly" });
  assert.ok(aptly.some((c) => c.sentence.includes("Plough & Harrow")));
  assert.ok(aptly.every((c) => !c.sentence.includes("&amp;")));

  // The FN_discount example sits past the 12-row handler limit; the shared
  // decoder is exercised on it directly above, and no row may leak "&lowbar;".
  const discount = await dictionaryHandlers.corpus({ hwd: "discount" });
  assert.ok(discount.every((c) => !c.sentence.includes("&lowbar;")));

  const dine = await dictionaryHandlers.corpus({ hwd: "dine" });
  assert.ok(dine.some((c) => c.sentence.includes("à lacarte")));
  assert.ok(dine.every((c) => !/[ÃÂâ][\u0080-\u00BF\u20AC\u201A-\u201E\u2020-\u2026]/.test(c.sentence)));

  const helpList = await dictionaryHandlers.helpList();
  assert.ok(helpList.length > 0);
  assert.ok(helpList.every((p) => !/&(?:amp|lt|gt|nbsp|#\d+);/i.test(p.title)));
});
