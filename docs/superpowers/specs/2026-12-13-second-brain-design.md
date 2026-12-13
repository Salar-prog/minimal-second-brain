# Second Brain — Design Spec

Status: approved in conversation 2026-12-13. This spec is the source of truth for the implementation plan.

## 1. What it is

A single-user "second brain": dump a thought, find it later in different phrasing, have it
auto-linked and auto-categorized, get a daily quote-of-the-day, and run light spaced
repetition on the whole brain and per lens. Self-hosted, local-first, Ollama as the brain,
minimal setup, minimal hardware, low drift-away rate, a UI the user doesn't abandon.

House constraints (binding):
- Open-source only, no external APIs, no keys.
- Runs on the weakest hardware the user has: one Node 24 process (sidecar) + Ollama (already running).
- No build step. One HTML file UI. Data in one portable SQLite file.
- Fun-first: the daily ritual (quote + a few cards) is the anti-drift hook.

## 2. Architecture (Option B, as approved)

Three parts, mirroring the `notes-qa` shape:

| Part | What | Notes |
|------|------|-------|
| `serve.mjs` | Zero-dependency Node sidecar | `node:http` + built-in `node:sqlite` (Node 24, no install). Owns `brain.db`, calls Ollama, serves `index.html`. |
| `index.html` | The whole UI | Vanilla JS + CSS, no framework, no CDN. Talks to the sidecar over `fetch`. |
| `brain.db` | The only data file | SQLite. Portable: move the file + `node serve.mjs` = full brain on another machine. |
| `node_modules/` | Two vendored packages | `ts-fsrs@6.0.1` + `@open-spaced-repetition/srs-kit@1.0.1` (see §7). Committed; no npm install ever. |

Run: `node serve.mjs` → `http://127.0.0.1:8080`. Ollama is required to be up at
`http://127.0.0.1:11434` for full features; the offline ladder (§5) keeps everything
usable when it is down.

### Ollama roles
- **Embeddings** (default `nomic-embed-text`): semantic recall + auto-linking.
- **Chat** (default `qwen2.5:1.5b`): lens/tag suggestions, card drafts, quote weaving.
- Both model names are editable in Settings at any time (§6).

## 3. Data model (SQLite)

```sql
notes(id INTEGER PRIMARY KEY, text TEXT NOT NULL, created_at TEXT NOT NULL,
      embedding BLOB, embed_model TEXT, enriched INTEGER NOT NULL DEFAULT 0)
lenses(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)          -- user-owned domains/viewpoints
tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)            -- open vocabulary
note_lenses(note_id INT, lens_id INT, suggested INT NOT NULL DEFAULT 0,
            PRIMARY KEY(note_id, lens_id))
note_tags(note_id INT, tag_id INT, pinned INT NOT NULL DEFAULT 0,
         suggested INT NOT NULL DEFAULT 0, PRIMARY KEY(note_id, tag_id))
links(a INT, b INT, score REAL NOT NULL, PRIMARY KEY(a, b))       -- stored with a < b
cards(id INTEGER PRIMARY KEY, note_id INT, q TEXT NOT NULL, a TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','retired')),
      srs BLOB, due TEXT, created_at TEXT NOT NULL)               -- srs = serialized FSRS state
review_log(id INTEGER PRIMARY KEY, card_id INT, date TEXT NOT NULL, rating INT NOT NULL)
daily_log(date TEXT PRIMARY KEY, note_quoted INT, batch TEXT NOT NULL, mode TEXT NOT NULL)
settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)
```

Key rules:
- **Lenses are user-owned.** Full CRUD: add, rename, merge (merge keeps note
  associations on the surviving lens), delete. The LLM may *propose* a lens
  (`suggested=1`); nothing becomes real until the user confirms.
- **Tags are open.** LLM-suggested tags sit at `suggested=1`; the user can fix the
  spelling/wording, pin (`pinned=1` = survives future re-categorization), or dismiss.
- **Cards** are born `draft` (from LLM drafts or explicit creation). `promote` makes
  one `active` and into spaced repetition. Decks = `all` or `per lens` (join
  card → note → note_lenses).
- `enriched=1` on a note means its embedding, auto-links, and suggestions have been
  produced. `enriched=0` notes are queued for backfill when Ollama returns.

## 4. API (sidecar)

Six route groups. All JSON. Errors: `{ error: string }` + correct status.

| Method + path | Behavior |
|---|---|
| `POST /api/notes` `{text}` | Insert. If Ollama up: embed, auto-link (§5.2), LLM suggestions + card draft, set `enriched=1`. If down: insert `enriched=0`, return `suggest: false`. Response: `{id, links, suggestions, suggest}`. |
| `PUT /api/notes/:id` `{text}` | Edit; re-embed + re-link when online. |
| `DELETE /api/notes/:id` | Delete note, its links, card associations (cards deleted with note). |
| `GET /api/notes/:id` | Note + its tags, lenses, links (with neighbor texts), cards. |
| `POST /api/notes/:id/confirm` `{lenses[], tags[], pinned[], card{q,a}\|null}` | Materialize confirmed suggestions: create missing lens/tag rows (as confirmed, not suggested), mark `pinned`, optionally create the card as `draft`. |
| `POST /api/notes/:id/card` `{q,a}` | Explicit card creation (draft). |
| `GET /api/search?q=` | Semantic when online (cosine over embeddings, top 10); keyword fallback when offline or no embeddings. Response `{mode: "semantic"\|"keyword", results[]}`. |
| `GET /api/today` | `{quote, batch, streak}` — see §5. |
| `POST /api/cards/:id/promote` | `draft` → `active`, initializes FSRS state. |
| `POST /api/cards/:id/grade` `{rating: 1\|2\|3\|4}` | FSRS advance (Again/Hard/Good/Easy), updates `due`, writes `review_log`. |
| `GET /api/cards?deck=all\|lens:<id>` | Cards for the deck; batch defaults handled by `/api/today`. |
| `GET/POST /api/lenses`, `PUT /api/lenses/:id`, `POST /api/lenses/:id/merge {into}`, `DELETE /api/lenses/:id` | Lens CRUD. Merge: move note associations, drop the merged lens. |
| `GET/POST /api/tags`, `DELETE /api/tags/:id` | Tag CRUD (delete unassigns everywhere). |
| `GET /api/graph` | `{nodes: [{id, lens, tagCount}], edges: [{a, b, score}]}` for the Graph view. |
| `GET /api/settings`, `PUT /api/settings {embedModel, chatModel, batchSize}` | Model names, daily batch size (default 5). Changing `embedModel` queues re-embed of all notes (background, opportunistic — piggybacks on the backfill path, never blocks requests). |
| `GET /api/ollama` | `{online: bool, models: [names from /api/tags]}` for the Settings picker. |

## 5. The offline ladder + daily ritual

### 5.1 Ollama down → degrade, never block (the `notes-qa` pattern)
| Feature | Ollama up | Ollama down |
|---|---|---|
| Capture | save + embed + link + suggest | save untagged/unlinked (`enriched=0`), backfilled later |
| Search | semantic (cosine, top 10) | content-word overlap over all notes (keyword), `mode: "keyword"` |
| Quote | LLM-weave 1–3 related notes into one line, sources cited | one verbatim note of the day (deterministic per date) |
| UI | badge `● Ollama` | badge `○ offline` + which features degraded |

### 5.2 Auto-linking
On enrich: embed the note, take the top-4 nearest neighbors by cosine similarity
(threshold: only link if similarity ≥ 0.35) → `links` rows with score. Notes sharing a
lens or a pinned tag get a deterministic edge `score = 0.5 + 0.1 * sharedCount` (cap 0.9),
merged with the semantic edges (max wins). This keeps the graph meaningful even offline.

### 5.3 The daily ritual (`GET /api/today`)
- **Quote.** Pick 1–3 notes: today's pick is deterministic per date (hash of the date
  string → seed → pick from notes, weighted toward unquoted-recently, avoiding
  `daily_log` repeats for 7 days). Online: the chat model weaves them into one fresh
  line; response carries `sources: [{id, text}]` so the UI can cite. Offline: verbatim
  text of one note, `mode: "verbatim"`.
- **Batch.** `batchSize` (default 5) cards: sort `active` cards by `due` ascending, take
  the most-overdue first, then fill remaining slots **at random among the rest**
  (seeded by the date) — so a quiet day still surfaces a varied sample, and any given day
  is stable (recorded in `daily_log`).
- **Streak.** Consecutive days (ending today) with at least one `review_log` row or one
  `daily_log` row. Shown bottom-right; it is the "I came back" metric.

## 6. Models

Defaults: `nomic-embed-text` (embeddings), `qwen2.5:1.5b` (chat). Both editable in
Settings; the picker lists what Ollama actually has (`GET /api/ollama`). Changing the
embed model marks all notes for re-embed (background queue, §4). No model is hardcoded
in the UI.

## 7. SRS engine — FSRS, vendored

`js-fsrs` is deprecated; the maintained open-source library is **`ts-fsrs`**
(open-spaced-repetition, MIT; the algorithm Anki ships). Since Option B puts all logic
server-side, the browser never touches it:

- Vendor `ts-fsrs@6.0.1` + its only runtime dep `@open-spaced-repetition/srs-kit@1.0.1`
  into `node_modules/` by extracting the npm tarballs (no install, no lockfile, committed
  to the repo so `node serve.mjs` works on any machine with Node 24).
- `lib/srs.mjs` wraps it: `newCard()`, `grade(card, rating) → {card, due}`. `card.srs`
  stores the serialized FSRS state; `due` is an ISO date. Four-button grading
  (1=Again, 2=Hard, 3=Good, 4=Easy).
- Known limits: `ts-fsrs` deprecates its classic API in favor of `DefaultScheduler`
  (async, FSRS-7). We pin the **classic `FSRS` class** (synchronous, FSRS-5 defaults,
  stable, matches Anki's shipped behavior) and pin the exact version in
  `package.json` `overrides`-style comments. Upgrade path documented in README, not
  automated.

## 8. Views

Hash-routed inside `index.html`, one file, no build:
- `#/today` (default) — **locked layout**: quote-of-the-day on top (weaved or verbatim,
  source line), dump field under it ("NEW THOUGHT", Ctrl+K anywhere opens the capture
  overlay), due batch + streak at the bottom.
- `#/search` — "find any thought in your own words"; results show note, snippet, tags,
  lens, mode badge (semantic/keyword), one-tap "make card" and pin.
- `#/cards` — decks: **All** + one per lens; review mode with the 4 grade buttons;
  drafts list with promote.
- `#/graph` — canvas force layout (~80 lines, no lib): nodes colored by primary lens,
  edge alpha by score.
- `#/lenses` — the CRUD board: add/rename/merge/delete lenses; per-lens tag hygiene
  (merge/duplicate suggestions).
- `#/settings` — model pickers, batch size.

**Theme (locked 2026-12-13).** The UI ships one theme: the Ollama paper system
(tokens from the `design-md` skill, `references/ollama/DESIGN.md`) — paper-white
`#ffffff` canvas, pure-black pill CTAs (`rounded: 9999px`), 1px hairline borders
instead of shadows, terminal-card vocabulary for code surfaces, SF Pro Rounded-style
headings via the system stack (no CDN, no webfont; acceptable per the DESIGN.md
substitute note). The single inverted dark surface (`#171717` card, white pill) is
reserved for exactly one "look here" moment: the due-batch block on `#/today`.
Tokens go in as CSS custom properties in `index.html`; no second theme, no theme
picker in Settings.

## 9. House rules (verification)

`CLAIM.md` (one sentence): *"With Ollama down, the sidecar boots, a captured note is
found by keyword search, the quote degrades to a verbatim note of the day, card drafts
persist, and `/api/today` returns the same batch for the same date — no network beyond
localhost, no keys."*

`verify.mjs` stays red until every clause is proven: boot `serve.mjs` against a dead
Ollama port (`OLLAMA_BASE_URL` env override), run each clause, exit non-zero on failure.
Run: `node verify.mjs`. Also `node serve.mjs` smoke = UI loads.

## 10. Layout

```
experiment/second-brain/
  serve.mjs            sidecar (HTTP + routes + Ollama client + backfill queue)
  lib/db.mjs           node:sqlite open/migrate/helpers
  lib/srs.mjs          ts-fsrs wrapper
  lib/offline.mjs      keyword search, seeded batch, verbatim quote, content words
  lib/ollama.mjs       embeddings/chat/model-list client (env-overridable base URL)
  index.html           the UI (views §8, three themes)
  node_modules/        vendored ts-fsrs + srs-kit (committed)
  brain.db             the vault (gitignored)
  package.json         { "type": "module" } + pinned dependency notes
  CLAIM.md, verify.mjs, README.md
```
