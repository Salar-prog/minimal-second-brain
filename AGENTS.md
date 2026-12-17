# AGENTS.md

Local-first second brain: one Node 24 sidecar (`serve.mjs`), one portable SQLite file (`brain.db`), optional Ollama. No cloud, no build step. Every feature must keep working with Ollama down: search degrades to keyword, quotes to a deterministic verbatim note, graph edges reduce to lens/pinned-tag plus previously-persisted semantic links.

## Commands

- `npm start` / `node serve.mjs` — sidecar on `:8080` (`PORT` env overrides)
- `npm test` — full suite via `node --test "test/*.test.mjs"` (offline + mock-Ollama tests)
- `npm run verify` — `node verify.mjs`: end-to-end proof of every clause in `CLAIM.md`, Ollama down
- CI (`.github/workflows/ci.yml`) runs **both** test and verify on Node 24 — keep both green

## Layout

```
serve.mjs    HTTP API + static UI + backfill loop (boot + every 15 s)
lib/db.mjs   node:sqlite open + inline schema + cosine
lib/ollama.mjs  Ollama client: probes 2 s abort, embed/chat 30 s (first-time model loads), OLLAMA_BASE_URL (default :11434)
lib/srs.mjs  FSRS via ts-fsrs — the only dependency (committed node_modules)
lib/offline.mjs  keyword search, seeded picks, verbatim quote — no Math.random
index.html   single-file UI, hash router (today/search/cards/graph/settings)
```

API routes and the offline-ladder table live in `README.md` — don't restate them here.

Gitignored local dev artifacts (`brain.db` at the repo root, `tmp/`) are not part of the app — the DB is created on first boot.

## Testing conventions (easy to get wrong)

- Tests never touch the repo's `brain.db`. Each server-spawning test file reserves its own port (18080–18088; 18090 is `verify.mjs`, 18091 is `e2e.dist.test.mjs`) and a `DB_PATH=/tmp/*.db`, passed as env to a spawned `serve.mjs`. Lib-level tests (`db`, `srs`, `offline`, `ollama`) import `lib/` directly; `db.test.mjs` uses `:memory:`.
- Offline paths: `OLLAMA_BASE_URL=http://127.0.0.1:1` (dead port forces the offline ladder).
- Semantic paths: in-process mock Ollama on a dedicated port (11435–11440, or `listen(0)` as `ollama.test.mjs` does, for an ephemeral port), pointed at via `OLLAMA_BASE_URL`.
- New tests must follow the same pattern and pass with no Ollama installed.

## Gotchas

- `node_modules` is committed on purpose — zero-config clone, CI skips install. Do not run `npm install`.
- Schema is `CREATE TABLE IF NOT EXISTS` in `lib/db.mjs` — there is no migration system, so new columns won't apply to an existing `brain.db`; add explicit migration logic if the change needs it.
- Notes save with `enriched=0`; embedding + top-4 links (cosine ≥ 0.35) are fire-and-forget. PUT on a note or an embed-model change invalidates embeddings; the backfill loop re-enriches, never blocking requests.
- Settings API: camelCase JSON fields ↔ snake_case `settings` keys.
- Online features expect Ollama with `nomic-embed-text` (embed) + `qwen2.5:1.5b` (chat) pulled — the settings defaults; if they're missing, semantic paths silently degrade to the offline ladder (`isOnline()` only probes `/api/tags`).
- 7 of 9 server-spawning test files hardcode `cwd: "/home/a/projects/experiment/second-brain"` (or the `ROOT` constant); `routes.test.mjs` and `e2e.dist.test.mjs` omit it. The suite only passes from this checkout — new tests should omit `cwd` and inherit. `e2e.dist.test.mjs` is script-style: no `node:test`, top-level spawn, `process.exit(1)` on failure.
- Behavior changes must keep `CLAIM.md` true; update the claim and `verify.mjs` together.
