// verify.mjs — proves every CLAIM.md clause with Ollama down (spec §9).
// Boots serve.mjs against a dead Ollama port + temp db, runs each clause,
// exits 0 on all-pass / 1 on first failure.
import { spawn } from "node:child_process";
import fs from "node:fs";

const PORT = 18090;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = "/tmp/verify-second-brain.db";
const ENV = {
  ...process.env,
  PORT: String(PORT),
  DB_PATH,
  OLLAMA_BASE_URL: "http://127.0.0.1:1", // dead port -> forces offline
};

let proc = null;
async function boot() {
  proc = spawn("node", ["serve.mjs"], { env: ENV, stdio: "ignore" });
  const start = Date.now();
  while (Date.now() - start < 5000) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.status === 200 || res.status === 404) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("sidecar did not boot");
}
async function stop() {
  proc.kill();
  await new Promise((r) => setTimeout(r, 100));
}
const json = async (path, opts) => {
  const res = await fetch(`${BASE}${path}`, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${body.error || ""}`);
  return body;
};
const post = (path, body) =>
  json(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

let failed = 0;
async function clause(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    console.error(`FAIL ${name}: ${e.message}`);
    failed = 1;
  }
}

for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) fs.existsSync(f) && fs.unlinkSync(f);
await boot();

await clause("1. sidecar boots, serves UI (no network beyond localhost)", async () => {
  const res = await fetch(`${BASE}/`);
  if (res.status !== 200 || !/text\/html/.test(res.headers.get("content-type") || ""))
    throw new Error(`GET / -> ${res.status}`);
});

const note = await (async () => post("/api/notes", { text: "verify probe note" }))();
await clause("2. captured note found by keyword search", async () => {
  const out = await json("/api/search?q=verify+probe");
  if (out.mode !== "keyword") throw new Error(`expected offline keyword mode, got ${out.mode}`);
  if (!out.results.some((r) => r.id === note.id)) throw new Error("note not in results");
});

await clause("3. quote degrades to verbatim", async () => {
  const t = await json("/api/today");
  if (!t.quote || t.quote.mode !== "verbatim") throw new Error(`quote: ${JSON.stringify(t.quote)}`);
});

await clause("4. card draft persists (promote survives restart)", async () => {
  const c = await post(`/api/notes/${note.id}/card`, { q: "persist?", a: "yes" });
  await post(`/api/cards/${c.id}/promote`);
  await stop();
  await boot();
  const cards = await json("/api/cards?deck=all");
  if (!cards.some((k) => k.id === c.id && k.status === "active"))
    throw new Error("promoted card missing after restart");
});

let first, second;
await clause("5. /api/today: same batch for same date", async () => {
  first = await json("/api/today");
  second = await json("/api/today");
  if (JSON.stringify(first.batch) !== JSON.stringify(second.batch))
    throw new Error(`batch changed: ${first.batch} vs ${second.batch}`);
});

await stop();
for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) fs.existsSync(f) && fs.unlinkSync(f);
process.exit(failed);
