# second-brain

[![CI](https://github.com/Salar-prog/minimal-second-brain/actions/workflows/ci.yml/badge.svg)](https://github.com/Salar-prog/minimal-second-brain/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/Salar-prog/minimal-second-brain/blob/main/LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A524-green)](https://nodejs.org)
[![build](https://img.shields.io/badge/build-step-none-informational)](https://github.com/Salar-prog/minimal-second-brain)

### Troubleshooting
If semantic features (auto-linking, semantic search) seem missing, verify your Ollama models are pulled:
`ollama list` (should show `nomic-embed-text` and `qwen2.5:1.5b`)

**Your thoughts, on your machine.** A local-first second brain: one Node sidecar,
one portable SQLite file, Ollama for embeddings/chat. No cloud, no API keys, no
build step. When Ollama is down it degrades to keyword search and verbatim quotes —
the brain still works.

[▶ Watch the 60-second demo](#demo)

## Why

Note apps ship your thinking to a cloud and stop working without it. Second-brain
keeps the whole system in one file (`brain.db`) you own: notes, spaced-repetition
cards, lenses/tags, semantic links, settings. The model layer is pluggable and
local (Ollama) — swap models in Settings and every note re-embeds in the background.

## Quickstart

Requires Node ≥ 24 (no npm install — `node_modules` is committed) and, for the
online features, [Ollama](https://ollama.com) with `nomic-embed-text` and
`qwen2.5:1.5b` pulled:

```sh
git clone https://github.com/Salar-prog/minimal-second-brain.git
cd minimal-second-brain
node serve.mjs            # or: npm start
# open http://127.0.0.1:8080
```

Everything works without Ollama — you just lose semantic search, auto-linking,
and LLM-weaved quotes (the offline ladder below).

## The offline ladder

| Feature | Ollama online | Ollama offline |
|---|---|---|
| Capture | save + embed + auto-link (background) | save untagged/unlinked, backfilled later |
| Search | semantic (cosine, top 10) | content-word keyword overlap, `mode: "keyword"` |
| Quote of the day | chat model weaves today's note, sources cited | deterministic verbatim note of the day |
| Links/graph | semantic edges merged with deterministic ones | deterministic lens/pinned-tag edges only |
| Review (SRS) | local (FSRS) | local (FSRS) |

## Features

- **Capture** — dump a thought (Ctrl+K anywhere); it's embedded and linked to its
  4 nearest neighbors while you do something else.
- **Search** — find any thought in your own words; semantic online, keyword offline.
- **Review** — FSRS spaced repetition (`ts-fsrs`), per-lens decks, a due-batch of the
  day with a streak counter.
- **Lenses & tags** — your own domains and pinned tags; they drive decks and graph edges.
- **Graph** — force-directed canvas view: notes as nodes, edges from shared lenses,
  pinned tags, and semantic similarity.
- **Today** — quote of the day (weaved or verbatim), due batch, streak.
- **Settings** — embed model, chat model, batch size. Changing the embed model queues
  a background re-embed of every note (piggybacks on backfill, never blocks requests).

## Architecture

```
index.html   single-file UI (hash router: today / search / cards / graph / settings)
   │  fetch
serve.mjs    Node 24 sidecar: HTTP API + static UI + backfill loop (15 s)
   ├─ lib/db.mjs       node:sqlite (zero native deps), schema + cosine
   ├─ lib/ollama.mjs   Ollama client (embed / chat / status, 2 s timeouts)
   ├─ lib/srs.mjs      FSRS via vendored ts-fsrs
   └─ lib/offline.mjs  keyword search, seeded picks, verbatim quote (no Math.random)
brain.db     the whole brain — one portable file
```

Data flow: capture → note row (`enriched=0`) → background enrich embeds it,
stores the vector + `embed_model`, writes `links` (top-4, cosine ≥ 0.35). The
boot-time + periodic backfill re-enriches anything stale — including after an
embed-model change in Settings.

## API

| Route | Notes |
|---|---|
| `POST /api/notes` · `GET/PUT/DELETE /api/notes/:id` | notes; PUT invalidates the embedding (re-enrich queued) |
| `POST /api/notes/:id/card` · `PUT /api/cards/:id/grade` | SRS cards; ratings 1–4 (Again…Good/Excellent) |
| `GET /api/cards?deck=all\|<lens>\|drafts` | per-lens decks, drafts |
| `POST /api/lenses` · `POST /api/tags` · …/:id/confirm, /merge | lenses, pinned tags, suggested→confirmed |
| `GET /api/search?q=` | `{ mode: "semantic" \| "keyword", results }` |
| `GET /api/graph` | `{ nodes, edges }` — deterministic edges + links-table overlay |
| `GET /api/today` | `{ quote, batch, streak }` |
| `GET/PUT /api/settings` | `embedModel`, `chatModel`, `batchSize` (camelCase JSON ↔ snake_case keys) |
| `GET /api/ollama` | `{ online, models }` |

## Development

```sh
node --test "test/*.test.mjs"   # 29 tests; Ollama-down + mock-Ollama suites
node verify.mjs                 # end-to-end claims, Ollama down
```

Tests run with Ollama unreachable (`OLLAMA_BASE_URL=http://127.0.0.1:1`);
semantic-path tests use a mock Ollama on dedicated ports. `CLAIM.md` states
what must stay true; `verify.mjs` checks it.

## Demo

<video src="media/launch.mp4" controls muted style="max-width:100%"></video>

## License

MIT — see [LICENSE](LICENSE).
