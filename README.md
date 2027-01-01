# Longman Exams Dictionary

<p align="center">
  <img src="media/readme-banner.png" alt="Longman Exams Dictionary" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-27%20Golden%20Gate-000000?logo=apple&logoColor=white" alt="macOS">
  <img src="https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/SQLite-42k%20entries-003B57?logo=sqlite&logoColor=white" alt="SQLite">
  <img src="https://img.shields.io/badge/Glaze-0.14-364395" alt="Glaze">
  <img src="https://img.shields.io/badge/offline-100%25-008638" alt="Offline">
  <img src="https://img.shields.io/badge/License-MIT-FFB81C" alt="License">
  <a href="https://github.com/Mihai-Codes/longman-exams-dictionary/actions/workflows/verify.yml"><img src="https://github.com/Mihai-Codes/longman-exams-dictionary/actions/workflows/verify.yml/badge.svg" alt="CI"></a>
</p>

Unofficial native macOS port of the classic **Longman Exams Dictionary CD-ROM (2006)**, built for upper-intermediate to advanced learners preparing for FCE, CAE, IELTS, TOEIC and TOEFL. Fully offline, no account, no tracking. Live on the [Glaze Store](https://www.glaze.app/) by Raycast.

## Screenshots

| Dictionary · ’bout | Exams Coach · ABOUT/APPROXIMATELY |
|---|---|
| ![Dictionary entry for “’bout,” showing its definition and corpus examples](media/L-entry.png) | ![Exams Coach topic “ABOUT/APPROXIMATELY,” with related-word definitions](media/L-coach-detail.png) |

| Guide · Guide contents | About |
|---|---|
| ![Guide contents page listing the five study journeys](media/L-guide-article.png) | ![About dialog showing dictionary and corpus statistics](media/L-about.png) |

## Features

- **Dictionary** — 42,380 headwords with pronunciations (IPA), verb forms, collocations and corpus examples; Top 1000 exam-priority markers plus Longman Communication 3000 frequency bands (S1–S3 spoken, W1–W3 written); debounced instant search with A–Z paging, accent-insensitive and wildcard matching, and did-you-mean suggestions
- **Quick lookup** — copy a word in any app and press ⌘⌥Space to look it up in place
- **Saved words that travel** — export your saved words to Anki as a TSV (word, IPA, part of speech, definition, example), and review them in-app with spaced repetition: overdue cards first, new cards capped daily
- **Exams Coach** — 762 exam topics with related-word glosses, exam-guide chips and study streaks with XP
- **Guide** — the study handbook as five readable journeys (start here, dictionary skills, exam guides, choosing a precise word, about), with accessible tables
- **Compact windows** — Dictionary, Exams Coach and Guide switch to full-width list/detail navigation below 640px; desktop split views remain unchanged
- **Clearer entries** — long headwords wrap cleanly and repeated verb forms are grouped
- **Motion preferences** — Auto follows macOS Reduce Motion, with an explicit On option
- **Common mistakes** — wrong vs right minimal pairs with plain explanations and tappable cross-reference jumps
- **Fully offline** — SQLite corpus, pronunciation audio and illustrations all on-device; light and dark mode

## Tech stack

| Layer | Choice |
|---|---|
| App shell | Glaze 0.14 (native macOS, Apple Silicon) |
| Renderer | React 19 + TypeScript 5.5, Tailwind v4 |
| Data | SQLite (FTS5 search) via Git LFS, JSON fallback |
| Search | Exact + prefix + inflection + BM25 fallback, 150ms debounce |
| Media | CD pronunciation audio, 1,352 illustrations |

## Project structure

```
./
├── main/
│   ├── index.ts                 # window lifecycle + application menu
│   ├── handlers/
│   │   ├── dictionary.ts        # SQLite search, entries and Guide backend
│   │   ├── input.ts             # bounded IPC input normalization
│   │   ├── library.ts           # history and saved words
│   │   ├── app.ts               # package info for framework components
│   │   └── index.ts             # IPC registration (+ online bridge)
│   └── windows/                 # window URL/preload resolution
├── renderer/
│   ├── main/
│   │   ├── home-view.tsx        # Dictionary, Exams Coach and Guide
│   │   ├── router.tsx           # routes (+ root-view theme/IPC shell)
│   │   ├── compact-layout.ts    # responsive list/detail panes
│   │   ├── gamification.ts      # streak/XP progression (+ sanitizing)
│   │   ├── motion.ts            # system Reduce Motion preference
│   │   ├── request-guard.ts     # stale async request protection
│   │   ├── selection-intent.ts  # one-shot selection tracking
│   │   └── verb-forms.ts        # duplicate verb-form grouping
│   ├── shared/
│   │   ├── anki.ts              # Saved-words TSV export format
│   │   ├── lru.ts               # bounded caches
│   │   ├── phonetics.ts         # CD phonetic-font codepoints → IPA
│   │   ├── spaced-repetition.ts # review scheduling (grade/due/sanitize)
│   │   └── text.ts              # entity decoding + mojibake repair
│   └── styles.css               # Pearson/Longman styling
├── data/led_full.sqlite         # recovered corpus (Git LFS)
├── data/help/*.htm              # Guide pages
├── data/images/ and data/audio/ # illustrations + pronunciation
└── scripts/
    ├── verify.mjs               # portable repo invariants (CI)
    ├── dictionary-handler-fixture.ts  # loads real handlers in tests
    └── *.test.ts                # unit and real-corpus handler tests
```

## Setup

```bash
git lfs install         # once per machine
git lfs pull            # fetch the 350MB corpus
npm install
npm test                # portable suite — no Glaze SDK needed (Node ≥24)
npm run typecheck:test  # typecheck the tests themselves
bash glaze-node.sh build
bash glaze-node.sh repackage
```

## CI

Hosted CI (`verify`) runs on every push, on a weekly schedule on `main`, and
fails on high/critical advisories in production dependencies (`npm audit
--omit=dev --audit-level=high`): install, repo invariants, unit tests, full
`tsc` against committed SDK type stubs, and esbuild bundle-ability for both
processes. Dependabot proposes grouped weekly npm and GitHub Actions updates
so the lockfile never drifts far enough for a security fix to become a large
jump. The Glaze CLI and linker exist only inside the desktop app (the SDK is
not published to npm), so the real `glaze-node.sh verify` (lint, type-check,
native build) runs locally before each store release.

## Data provenance

Corpus recovered from a retail Longman Exams Dictionary CD-ROM (Pearson Longman, 2006) for preservation and personal study. Unofficial community port — not affiliated with or endorsed by Pearson. Distributed here for archival purposes; if you own the rights and object, open an issue.

## License

Code: MIT. Corpus and Longman content remain the property of their respective owners.
