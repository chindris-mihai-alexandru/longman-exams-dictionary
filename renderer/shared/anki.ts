// Anki plain-text (.tsv) export for Saved words. Format per Anki docs:
// UTF-8, tab-separated, #key:value headers first (#separator before
// #columns), headerless data rows mapped by column order on import.

export type AnkiCard = {
  word: string;
  pronunciation: string;
  partOfSpeech: string;
  definition: string;
  example: string;
};

function field(value: string): string {
  return value.replace(/[\t\r\n]+/g, " ").trim();
}

export function buildAnkiTsv(cards: AnkiCard[]): string {
  const lines = [
    "#separator:Tab",
    "#html:false",
    "#tags:longman-saved",
    `#columns:${["Word", "Pronunciation", "Part of speech", "Definition", "Example"].join("\t")}`,
  ];
  for (const c of cards) {
    const pronunciation = c.pronunciation.trim() ? `/${c.pronunciation.trim()}/` : "";
    lines.push([c.word, pronunciation, c.partOfSpeech, c.definition, c.example].map(field).join("\t"));
  }
  return lines.join("\n") + "\n";
}
