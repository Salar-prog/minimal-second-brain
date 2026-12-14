# The Pitch — second-brain

## The problem

Every "second brain" app is a subscription, a cloud, and a lock: your thoughts
live on someone else's server, in someone else's format, and stop working when
the network (or the company) stops. Local note apps are the opposite failure:
no recall layer, no spacing, no synthesis — just files.

## The insight

A personal brain should have **one file, one process, one model layer you own**:
SQLite for the notes, FSRS for the review science, and a local LLM (Ollama) for
recall and synthesis. If the model is down, the brain degrades — it doesn't stop.

## What it is

`second-brain` is a Node 24 sidecar + a single-file UI + one portable `brain.db`:

- **Capture anything** — embedded and auto-linked to its 4 nearest thoughts in the background.
- **Find it in your own words** — semantic search online, keyword search offline.
- **Actually remember** — FSRS spaced repetition, per-lens decks, a due batch and streak each morning.
- **See the shape of your thinking** — a force-directed graph of notes, lenses, and semantic links.
- **Weave, don't repeat** — the day's quote is woven by a local chat model with cited sources; offline it degrades to a verbatim note of the day.
- **Swap models, keep your brain** — change the embed model in Settings and every note re-embeds in the background, never blocking the app.

No cloud. No API keys. No build step. MIT licensed.

## Why it's different

| | Obsidian / Notion | Cloud AI note apps | **second-brain** |
|---|---|---|---|
| Data | your files, no recall layer | vendor's cloud | **one portable SQLite file** |
| Recall | manual folders/tags | vendor's models | **local Ollama, model-swappable** |
| Offline | reads fine | dead | **fully functional (keyword + verbatim)** |
| Memory science | add-ons | none built-in | **FSRS built in** |
| Cost | $ | subscription | **0** |

## 60-second demo script

1. `node serve.mjs` → open `http://127.0.0.1:8080` (5 s).
2. Ctrl+K, dump a half-formed thought, close the overlay (5 s).
3. `/search`: type the thought back in *your own words* — the semantic hit appears (10 s).
4. `/today`: today's quote, woven and cited; the due batch and streak below it (10 s).
5. `/graph`: the new note has already grown edges to its neighbors (10 s).
6. Kill Ollama. `/search` now says `keyword`; `/today`'s quote is verbatim — the app is alive (15 s).
7. `brain.db` is the whole brain — copy it, move it, diff it (5 s).

## Status & ask

MVP + settings/re-embed + weaved quote are done and tested (29 tests, Ollama-down
and mock-Ollama suites, `verify.mjs` end-to-end claims). Looking for: a co-builder
on the UI/graph side, and a stress test on a real 1,000-note corpus.
