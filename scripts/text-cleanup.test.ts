import assert from "node:assert/strict";
import test from "node:test";
import { cleanCorpusText, cleanPronunciation, decodeHtmlEntities, htmlToPlainText, repairMojibake } from "../renderer/shared/text.ts";
import { loadDictionaryHandlers } from "./dictionary-handler-fixture.ts";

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

test("pronunciation strips the CD phonetic delimiter without touching real brackets in defs", () => {
  assert.equal(cleanPronunciation(";ækë\"demûk&lt;"), ";ækë\"demûk");
  assert.equal(cleanPronunciation(";wi:k\"end&lt; \"wi:kend"), ";wi:k\"end \"wi:kend");
  assert.equal(cleanPronunciation(";neûÐÊn\"waûd&lt;, \"neûÐÊnwaûd"), ";neûÐÊn\"waûd, \"neûÐÊnwaûd");
  assert.equal(cleanPronunciation(";ækë\"demûk&#60;"), ";ækë\"demûk");
  assert.equal(cleanPronunciation("\"neglÂžeû"), "\"neglÂžeû");
  assert.equal(cleanCorpusText("a pair of brackets &lt; &gt;"), "a pair of brackets < >");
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
  assert.equal(academic?.pron, ";ækë\"demûk");
  assert.ok(!academic?.pron.includes("<"));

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
