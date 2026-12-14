# Second Brain — MVP Roadmap

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Finish the MVP per the approved scope: working search + `/api/today`, a usable single-file UI (today/search/cards/capture), and an automated + manual verification gate.
**Architecture:** Node 24 sidecar owns SQLite + Ollama calls; `index.html` is the whole UI; `lib/offline.mjs` provides the offline ladder. All backend features work with Ollama down.
**Spec:** `docs/superpowers/specs/2026-12-13-second-brain-design.md` (§4 API, §5 offline ladder/ritual, §8 views, §9 house rules)

## Global Constraints

- Node 24, zero runtime npm deps except vendored `ts-fsrs@6.0.1` + `srs-kit@1.0.1`. No build step, one `index.html`, one `brain.db`.
- Tests: `node --test "test/*.test.mjs"` (glob form; bare directory arg is broken on Node 24). Must pass with Ollama down (`OLLAMA_BASE_URL=http://127.0.0.1:1`).
- UI theme locked: Ollama paper system (§8) — white canvas, black pill CTAs, hairline borders, one `#171717` inverted surface reserved for the due-batch block on `#/today`.
- Errors are `{error: string}` + correct HTTP status.
- Post-MVP (explicitly out of scope here, tracked for later): `#/graph`, `#/settings` + re-embed queue, `GET /api/ollama` model picker, backfill queue, `links` persistence beyond enrich-time.

## Done (already committed or green)

- [x] Sidecar, db schema, SRS wrapper, Ollama client, notes CRUD, confirm/card, lenses+tags CRUD, cards promote/grade/decks
- [x] `lib/offline.mjs` (keyword search, seededPick, verbatimQuote, contentWords) + `test/offline.test.mjs` green

## Task 1: `GET /api/search` (spec §4, §5.1)

**Files:** Modify `serve.mjs`; existing `test/search.test.mjs` (2 red tests) is the gate.

**Interfaces:**
- Consumes: `lib/offline.mjs` `keywordSearch(notes, query)`; `db.prepare(...).all()`; Ollama `embed()` for query vector; `cosine` in `lib/db.mjs`.
- Produces: `GET /api/search?q=` → `{mode: "semantic"|"keyword", results: [{id, text, score}]}`.

- [x] **Step 1: Implement route** — if Ollama online: embed `q`, cosine top-10 over notes with non-NULL embedding → `mode: "semantic"`. Else / on failure: load all notes, `keywordSearch` → `mode: "keyword"`. Empty `q` → 400.
- [x] **Step 2:** `node --test "test/search.test.mjs"` → both pass. Then full suite.
- [x] **Step 3:** Commit `feat: GET /api/search with semantic + keyword fallback`.

## Task 2: `GET /api/today` (spec §5.3)

**Files:** Modify `serve.mjs`; create `test/today.test.mjs`.

**Interfaces:**
- Consumes: `verbatimQuote`, `seededPick` from `lib/offline.mjs`; `daily_log` + `review_log` tables; `settings.batch_size` (default 5).
- Produces: `{quote: {text, mode: "verbatim"|"weave", sources: [{id, text}]}, batch: [card ids up to batchSize], streak: int}`. Writes today's `daily_log` row. Same date + same data ⇒ same batch (seeded by date).

- [x] **Step 1: Write failing tests** — (a) empty db → quote null, batch empty, streak 0; (b) notes + active cards → batch = most-overdue first + seeded fill, deterministic across two calls same day; (c) streak counts consecutive days with review_log rows.
- [x] **Step 2:** Implement. Quote: `verbatimQuote(allNotes, todayISO)`; batch: sort active cards by `due` asc, take `batchSize`, fill remaining slots via `seededPick(todayISO, n, rest)`; streak: walk back from today over distinct dates in `review_log` ∪ `daily_log`.
- [x] **Step 3:** `node --test "test/today.test.mjs"` green, full suite green.
- [x] **Step 4:** Commit `feat: GET /api/today ritual (quote, seeded batch, streak)`.

## Task 3: `index.html` MVP UI (spec §8, views: today, search, cards, capture)

**Files:** Create `index.html`; modify `serve.mjs` to serve it at `GET /` (Content-Type text/html). Hash-routed, vanilla JS, Ollama paper theme as CSS custom properties.

- [x] **Step 1: Shell** — nav (Today / Search / Cards), hash router, capture box on `#/today` (POST `/api/notes`, Ctrl+K opens capture overlay), Ollama paper tokens.
- [x] **Step 2: `#/today`** — quote on top (text + source line), dump field, due-batch block in the single inverted `#171717` surface, streak bottom-right.
- [x] **Step 3: `#/search`** — input → `/api/search?q=`, results with mode badge; per result "make card" (POST `/api/notes/:id/card`).
- [x] **Step 4: `#/cards`** — decks All + per lens (`GET /api/cards?deck=...`), 4 grade buttons (POST `/api/cards/:id/grade`), drafts list with promote.
- [x] **Step 5: Serve + smoke test** — add a test asserting `GET /` returns 200 text/html containing `#/today`. Manual: `node serve.mjs` → open `http://127.0.0.1:8080`, capture a note, find it in search, promote+grade a card.
- [x] **Step 6:** Commit `feat: index.html MVP UI (today, search, cards, capture)`.

## Task 4: Verification gate (spec §9)

**Files:** Create `verify.mjs`, `CLAIM.md`; extend `README.md` with run + manual smoke.

- [x] **Step 1: `verify.mjs`** — boots `serve.mjs` against dead Ollama port + temp `brain.db`, proves each CLAIM clause: (1) sidecar boots, (2) captured note found by keyword search, (3) quote degrades to verbatim, (4) card draft persists (promote survives restart), (5) `/api/today` returns same batch for same date. Exit 0 all-pass / non-zero first failure.
- [x] **Step 2: `CLAIM.md`** — the one-sentence claim (spec §9 verbatim).
- [x] **Step 3: `README.md`** — prerequisites (Node 24, Ollama optional), `node serve.mjs`, port/env vars, test commands, `node verify.mjs`, manual 60-second smoke (open UI, capture, search, review a card), FSRS upgrade note (spec §7 limits).
- [x] **Step 4:** `node verify.mjs` exits 0; full suite green. Commit `chore: verify.mjs + CLAIM.md + README (house-rule gate)`.

## Definition of Done (MVP)

`node --test "test/*.test.mjs"` green · `node verify.mjs` exits 0 · manual smoke passes · all tasks committed.

## Test workflow (standing rule for later features)

Automatic: every route/library ships with its failing test first; suite is the gate. Manual: after each milestone, run the 60-second smoke from README. New features only start when both are green.
