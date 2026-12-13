# Second Brain Implementation Plan

**Spec:** `../specs/2026-12-13-second-brain-design.md`
**Date:** 2026-12-13

## Global Constraints

- Node 24, zero npm dependencies at runtime. Only vendored packages: `ts-fsrs@6.0.1` + `@open-spaced-repetition/srs-kit@1.0.1` (Task 3).
- Tests: `node --test "test/**/*.test.mjs"` with `node:test` + `node:assert/strict` (glob form — a bare directory arg is broken on Node 24; ratified from Task 1's RED evidence). No framework. Tests must pass with Ollama down (point at a dead port via env).
- `brain.db` is gitignored; `node_modules/` (vendored) is committed.
- All routes are JSON. Errors: `{ error: string }` + correct HTTP status.
- `serve.mjs` reads `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`) and `PORT` (default `8080`) from env.
- UI: one `index.html`, vanilla JS, no CDN, no build. Single theme: Ollama paper system (spec §8) as CSS custom properties; system font stacks only (SF Pro Rounded absent on Linux — use `system-ui`/`ui-sans-serif`/`ui-monospace`, per DESIGN.md substitute note).
- Spec §-numbers below refer to the design spec.

## Tasks

### Task 1: Scaffold, git init, test harness

- [ ] `cd /home/a/projects/experiment/second-brain && git init`
- [ ] `package.json`:
  ```json
  { "name": "second-brain", "type": "module", "scripts": { "start": "node serve.mjs", "test": "node --test test/" } }
  ```
- [ ] `.gitignore`: `brain.db`, `.superpowers/`
- [ ] `test/db.test.mjs` (red): imports `lib/db.mjs`, expects `migrate` to be exported. `lib/db.mjs` does not exist yet — run `node --test test/` → fails with ERR_MODULE_NOT_FOUND. That is the red state.
- [ ] Commit: "scaffold"

### Task 2: lib/db.mjs (schema + helpers)

- [ ] `test/db.test.mjs` (green): with `DB_PATH` env pointed at a temp file, `migrate(db)` creates all §3 tables; a note insert + `notes` helper round-trips; re-running `migrate` is idempotent.
- [ ] `lib/db.mjs`:
  ```js
  import { DatabaseSync } from "node:sqlite";
  const SCHEMA = `
    CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, text TEXT NOT NULL,
      created_at TEXT NOT NULL, embedding BLOB, embed_model TEXT,
      enriched INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS lenses(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS note_lenses(note_id INT, lens_id INT, suggested INT NOT NULL DEFAULT 0,
      PRIMARY KEY(note_id, lens_id));
    CREATE TABLE IF NOT EXISTS note_tags(note_id INT, tag_id INT, pinned INT NOT NULL DEFAULT 0,
      suggested INT NOT NULL DEFAULT 0, PRIMARY KEY(note_id, tag_id));
    CREATE TABLE IF NOT EXISTS links(a INT, b INT, score REAL NOT NULL, PRIMARY KEY(a, b));
    CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, note_id INT, q TEXT NOT NULL, a TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','retired')),
      srs BLOB, due TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS review_log(id INTEGER PRIMARY KEY, card_id INT,
      date TEXT NOT NULL, rating INT NOT NULL);
    CREATE TABLE IF NOT EXISTS daily_log(date TEXT PRIMARY KEY, note_quoted INT, batch TEXT NOT NULL, mode TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `;
  export function open(dbPath) { const db = new DatabaseSync(dbPath); db.exec("PRAGMA journal_mode=WAL"); db.exec(SCHEMA); return db; }
  export default { open };
  ```
  (Schema is the source of truth; §3 wording is descriptive.)
- [ ] Run tests green. Commit: "db layer"

### Task 3: Vendor ts-fsrs + srs-kit, lib/srs.mjs

- [ ] Vendor (already extracted in `/tmp/opencode/fsrs-vendor`):
  ```sh
  mkdir -p node_modules/@open-spaced-repetition
  cp -r /tmp/opencode/fsrs-vendor/package node_modules/ts-fsrs
  # srs-kit was extracted to /tmp/opencode/fsrs-vendor/srs-kit/package
  cp -r /tmp/opencode/fsrs-vendor/srs-kit/package node_modules/@open-spaced-repetition/srs-kit
  ```
  (If `/tmp/opencode/fsrs-vendor/srs-kit` does not exist, re-fetch: `curl -fsSL https://registry.npmjs.org/@open-spaced-repetition/srs-kit/-/srs-kit-1.0.1.tgz | tar -xz -C /tmp/opencode/fsrs-vendor/srs-kit`. The vendor step is reproducible; note the exact tarball URLs in `package.json` as a comment-free `vendored` field:
  ```json
  "vendored": { "ts-fsrs": "https://registry.npmjs.org/ts-fsrs/-/ts-fsrs-6.0.1.tgz",
                "@open-spaced-repetition/srs-kit": "https://registry.npmjs.org/@open-spaced-repetition/srs-kit/-/srs-kit-1.0.1.tgz" }
  ```
)
- [ ] `test/srs.test.mjs`: `srs.newCard()` returns a state with `due` in the past (new cards are immediately due); grading Good advances `due` into the future; grading Again moves it sooner than Good; `JSON.stringify` round-trip of `state` is lossless.
- [ ] `lib/srs.mjs`:
  ```js
  import { FSRS, Rating } from "ts-fsrs";
  const fsrs = new FSRS();
  export function newCard() {
    const c = { due: new Date().toISOString(), last: null, s: 0, d: 0, reps: 0, lapses: 0, state: "new", ... }
    // Use ts-fsrs createEmptyCard(now) — returns Card {due,last,state,s,d}
    return { ...createEmptyCard() };
  }
  export function grade(state, r) { const { card, log } = fsrs.next({ due: state.due, last: state.last, s: state.s, d: state.d, reps: state.reps, lapses: state.lapses, state: state.state }, new Date(), Rating[r]); return { ...card, rating: r, log }; }
  ```
  Exact field names come from `createEmptyCard` — read `node_modules/ts-fsrs/dist/index.d.cts` §Card (already inspected: `due, last, s, d, reps, lapses, state`).
- [ ] Run tests green. Commit: "vendor ts-fsrs + srs wrapper"

### Task 4: lib/offline.mjs (keyword search, seeded batch, verbatim quote)

- [ ] `test/offline.test.mjs`:
  - `contentWords("hello world hello")` → `["hello","world"]`, stopwords out.
  - `keywordSearch(notes, "world hello")` ranks the note containing both words above one containing neither; deterministic order.
  - `seededPick(5, 23, [a,b,c])` is stable across two calls with the same seed and returns 2 distinct items.
  - `verbatimQuote(notes, "2026-12-13")` picks the same note twice (deterministic by date).
- [ ] `lib/offline.mjs`: implement exactly these four exports (seed = date string → FNV-1a hash → mulberry32 PRNG). No other exports.
- [ ] Run tests green. Commit: "offline helpers"

### Task 5: lib/ollama.mjs (client, env-overridable)

- [ ] `test/ollama.test.mjs`: with `OLLAMA_BASE_URL=http://127.0.0.1:1` (dead port): `isOnline()` resolves false; `embed(texts)` returns null; `chat(prompt, model)` returns null; `listModels()` returns []. With a fake Ollama (a `node:http` server in the test that responds to `/api/embed`, `/api/chat`, `/api/tags`): all four resolve with real values.
- [ ] `lib/ollama.mjs`: `fetch`-based client; `OLLAMA_BASE_URL` read at call time (not module load) so tests can override; 2s timeout; `chat` sends `model` + `prompt` + `stream:false`; `embed` takes `model` + `input[]`.
- [ ] Run tests green. Commit: "ollama client"

### Task 6: serve.mjs HTTP core + note capture (POST/GET/PUT/DELETE)

- [ ] `test/routes.test.mjs`: start `serve.mjs` in a child process with `PORT=18080 DB_PATH=/tmp/... OLLAMA_BASE_URL=http://127.0.0.1:1`:
  - `POST /api/notes {text}` → 201, body has `id`, `suggest: false` (offline). Note row exists with `enriched=0`.
  - `GET /api/notes/:id` → 200 with `{text, tags: [], lenses: [], links: [], cards: []}`.
  - `PUT` edits text; `DELETE` removes the row.
- [ ] `serve.mjs`: `node:http` router (method + path-pattern table), `lib/db.mjs` open at startup (WAL), route handlers in §4. Capture: insert; if `isOnline()` → embed + link + suggest + card-draft (Task 9 wires LLM suggestion; for now set `enriched=1` with links + card draft when online); else enqueue backfill (`enriched=0` + in-memory queue drained on next online request).
- [ ] Run tests green. Commit: "http core + notes CRUD"

### Task 7: POST /api/notes/:id/confirm + card endpoints

- [ ] Test: with a note that has pending `note_lenses(suggested=1)` / `note_tags(suggested=1)` rows, `confirm {lenses:[names], tags:[names], pinned:[tagIds], card:{q,a}}` → creates missing lens/tag rows as non-suggested, flips confirmed rows' `suggested` to 0, sets pinned, creates a `draft` card; idempotent (re-confirm = no-ops). `POST /api/notes/:id/card` creates a draft card.
- [ ] Implement in `serve.mjs`. Commit: "confirm + cards"

### Task 8: Search (semantic + keyword fallback)

- [ ] Test: offline → `GET /api/search?q=` returns `mode:"keyword"` with results ranked by overlap. Online (fake Ollama in test returns fixed embeddings) → `mode:"semantic"`, top-10 by cosine over stored embeddings.
- [ ] `lib/db.mjs` gets a `cosine` helper (embeddings are float32 BLOBs). Implement §5.1 fallback in `serve.mjs`. Commit: "search"

### Task 9: LLM suggestion + card-draft on capture (online path)

- [ ] Test: fake Ollama `/api/chat` returns `{"lenses":["work"],"tags":["x"],"card":{"q":"?","a":"?"}}` JSON (prompt tells the model to return exactly this shape; parse defensively — bad JSON → no suggestions, still `enriched=1`). After capture, `GET /api/notes/:id` shows the suggestions with `suggested=1`.
- [ ] Implement: `enrichNote(id, text)` in `serve.mjs` (embed → top-4 cosine links at ≥0.35 → shared-lens/tag deterministic edges §5.2 → chat suggestion + card draft → set `enriched=1`). Backfill queue drains `enriched=0` notes through `enrichNote`. Commit: "enrich"

### Task 10: Lenses + Tags CRUD

- [ ] Test: `POST /api/lenses` creates; `PUT` renames; `POST /api/lenses/:id/merge {into}` moves `note_lenses` rows (dedupe: a note in both survives on target only) and deletes source; `DELETE` unassigns everywhere. Tags: `POST` creates, `DELETE` unassigns.
- [ ] Implement in `serve.mjs`. Commit: "lenses + tags"

### Task 11: Cards: promote, grade, decks

- [ ] Test: promote a `draft` card → `active` + initialized `srs` + `due` (today). Grade Good → `srs` advances, `review_log` row written, `due` in the future. `GET /api/cards?deck=all` lists active; `deck=lens:<id>` joins card→note→note_lenses.
- [ ] Implement in `serve.mjs` (FSRS via `lib/srs.mjs`). Commit: "cards"

### Task 12: /api/today (quote, batch, streak)

- [ ] Test:
  - Offline: quote mode `verbatim`, one note, deterministic for a given date; `batch` = batchSize (default 5, or fewer if fewer active cards), most-overdue first, remainder seeded-random among rest; same date twice → same batch; `daily_log` row written; `streak` counts consecutive days with `review_log` or `daily_log` ending today.
  - Online: fake Ollama chat weaves 1–3 notes → quote is the model's line, `sources` listed, mode `weave`.
- [ ] Implement §5.3 in `serve.mjs`. Commit: "today"

### Task 13: Settings + re-embed queue + /api/ollama + /api/graph

- [ ] Test: `PUT /api/settings {embedModel:"new"}` → all notes marked `enriched=0` (re-embed queue = backfill queue); `GET /api/settings` returns `{embedModel, chatModel, batchSize, theme}` with defaults from §6. `GET /api/ollama` proxies Ollama's `/api/tags` → `{online, models[]}`. `GET /api/graph` → nodes with primary lens + edge list (max-wins merge per §5.2).
- [ ] Implement. Commit: "settings + graph + ollama status"

### Task 14: index.html — Today view (locked layout §8)

- [ ] `index.html`: hash router (`#/today` default), Ollama-paper CSS custom properties (spec §8 tokens: `#fff` canvas, black `rounded:9999px` pills, hairline `#e5e5e5` borders, `#171717` reserved for the single dark batch card), offline badge (`● Ollama` / `○ offline` from `GET /api/ollama` on load + capture response), Today layout: quote block on top (text + source line), capture field under it (submit → `POST /api/notes` → shows suggestions with tap-to-confirm → `POST /api/notes/:id/confirm`; LLM card-draft chip → tap → confirm creates draft), bottom: due batch cards (reveal answer → 4 grade buttons → `POST /api/cards/:id/grade`), streak counter.
- [ ] Manual verify: `node serve.mjs` → open `http://127.0.0.1:8080` → the three blocks render with seeded data. Commit: "today view"

### Task 15: index.html — Search view

- [ ] `#/search`: input → `GET /api/search?q=`, result rows (note, tags, lens chips, mode badge semantic/keyword, "make card" button → `POST /api/notes/:id/card` with a Q/A prompt, pin button → confirm payload). Commit: "search view"

### Task 16: index.html — Cards view

- [ ] `#/cards`: deck tabs (All + per lens from `GET /api/lenses`), active deck review mode (grade buttons), drafts section with promote buttons (`POST /api/cards/:id/promote`). Commit: "cards view"

### Task 17: index.html — Graph view

- [ ] `#/graph`: canvas, force layout (~80 lines, velocity + repulsion + edge springs, edge alpha by score, node color by primary lens, click node → that note's `/api/notes/:id` panel). No lib. Commit: "graph view"

### Task 18: index.html — Lenses view

- [ ] `#/lenses`: CRUD board — add, rename (inline), merge (pick survivor), delete; per-lens note count + tag list with merge/duplicate hints. Commit: "lenses view"

### Task 19: index.html — Settings view

- [ ] `#/settings`: model pickers populated by `GET /api/ollama`, batch size (writes `PUT /api/settings`). Model change shows "re-embedding in background" note. Commit: "settings view"

### Task 20: README + polish

- [ ] `README.md`: `node serve.mjs` → URL; Ollama required models (`ollama pull nomic-embed-text qwen2.5:1.5b`); model change + upgrade path (ts-fsrs → DefaultScheduler/FSRS-7, per spec §7).
- [ ] Delete any test scaffolding that is no longer needed; `node --test test/` all green; `node serve.mjs` smoke (UI loads). Commit: "readme"

### Task 21: CLAIM.md + verify.mjs (house rule §9)

- [ ] `CLAIM.md`:
  ```
  # CLAIM
  With Ollama down, the sidecar boots, a captured note is found by keyword search,
  the quote degrades to a verbatim note of the day, card drafts persist, and
  /api/today returns the same batch for the same date — no network beyond
  localhost, no keys.
  ```
- [ ] `verify.mjs` (copy the `notes-qa` harness pattern: boots `serve.mjs` with `PORT=<ephemeral> DB_PATH=<temp> OLLAMA_BASE_URL=http://127.0.0.1:1`, asserts each clause, exits non-zero on failure, prints one line per clause):
  1. Boot succeeds (HTTP 200 on `/`).
  2. `POST /api/notes` saves; `GET /api/search?q=` finds it via `mode:"keyword"`.
  3. `GET /api/today` → `mode:"verbatim"` with a note of the day; two calls same day → identical `batch`.
  4. Card draft persists: `POST /api/notes/:id/card` → `GET /api/cards?deck=all` lists it as `draft`.
  5. Streak present in the `/api/today` response.
- [ ] `node verify.mjs` → all clauses print, exit 0. Commit: "claim + verify (green)"

## Notes for the executor

- Test files import lib modules directly; `serve.mjs` tests use child-process boot so route tests exercise the real HTTP surface.
- `lib/offline.mjs` seeded helpers are the single source of truth for date-stable behavior — never use `Math.random()` in a path that `/api/today` touches.
- Keep `index.html` under one view-per-section structure with a shared `api()` fetch helper; no framework.
- If a task's code block says "read the .d.cts" — do it before writing, the API pins in spec §7 are the fallback.
