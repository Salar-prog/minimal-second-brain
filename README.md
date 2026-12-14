# second-brain

One portable `brain.db`, one Node 24 sidecar, one `index.html`. No build step, no
keys, no network beyond localhost. Ollama (local) enriches when up; everything
degrades offline when down.

## Prerequisites

- **Node 24** (uses `node:sqlite`).
- **Ollama, optional** — when down, the app runs the offline ladder: keyword search,
  verbatim quote, seeded due-batch. When up, set `OLLAMA_BASE_URL` (default
  `http://127.0.0.1:11434`) and pull `nomic-embed-text`. Captured notes then embed +
  link automatically (top-4 semantic neighbors, persisted to `links`); un-enriched
  notes backfill on a 15s loop once Ollama returns.

## Run

```sh
node serve.mjs          # http://127.0.0.1:8080
```

Env vars: `PORT` (default 8080), `DB_PATH` (default `./brain.db`),
`OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`).

Dependencies are vendored into `node_modules/` (ts-fsrs@6.0.1 + srs-kit@1.0.1,
committed) — no `npm install` needed.

## Test + verify

```sh
node --test "test/*.test.mjs"   # full suite (passes with Ollama down)
node verify.mjs                 # proves every CLAIM.md clause; exit 0 = all pass
```

## Manual 60-second smoke

1. `node serve.mjs` → open `http://127.0.0.1:8080`.
2. **Today**: dump a thought in the NEW THOUGHT box (or `Ctrl+K` anywhere) → Save.
3. **Search**: type a word from it → result appears with a `keyword` badge (offline).
4. On the result hit **make card** → in **Cards**, find it under *Drafts* → **promote**.
5. Reload **Today**: the card sits in the dark *Due now* block → grade it *Good*.
6. Streak bottom-right counts today.

## Known limits

- **FSRS**: vendored classic `FSRS` class (ts-fsrs@6.0.1, synchronous, FSRS-5
  defaults — matches Anki's shipped behavior). ts-fsrs deprecates it in favor of the
  async `DefaultScheduler` (FSRS-7); upgrading is a `lib/srs.mjs`-only change
  (`newCard`/`grade` signatures stay stable) once the vendored library is bumped.
- **Quote**: online the chat model weaves today's note into one fresh line (sources
  cited); offline it degrades to a deterministic verbatim note of the day.
- **Settings**: `#/settings` — embed/chat model + batch size; changing the embed model
  queues a background re-embed of all notes (never blocks requests).
