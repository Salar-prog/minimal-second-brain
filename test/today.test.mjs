import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = "/tmp/test-today.db";
const PORT = 18082;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ENV = { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" };

function startServer() {
  return spawn("node", ["serve.mjs"], { env: ENV, cwd: "/home/a/projects/experiment/second-brain" });
}

async function waitForServer(timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/today`);
      if (res.status === 200 || res.status === 404) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

function stopServer(proc) {
  // kill only; let SQLite recover the -wal on next open (data is WAL-resident until checkpoint)
  proc.kill();
}

function cleanDb() {
  for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) {
    try { fs.unlinkSync(f); } catch {}
  }
}

async function post(path, body) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function seedBrain() {
  const texts = ["alpha idea", "bravo idea", "charlie idea", "delta idea", "echo idea", "foxtrot idea", "golf idea"];
  for (const text of texts) {
    const r = await post("/api/notes", { text });
    assert.strictEqual(r.status, 201);
    const cr = await post(`/api/notes/${r.body.id}/card`, { q: "Q " + text, a: "A " + text });
    assert.strictEqual(cr.status, 201);
    const p = await post(`/api/cards/${cr.body.id}/promote`, {});
    assert.strictEqual(p.status, 200);
  }
  return texts;
}

test("today ritual: quote, seeded batch, streak (Ollama down)", async () => {
  cleanDb();
  // (a) empty brain: no quote, no batch, streak 0
  let proc = startServer();
  try {
    await waitForServer();
    const res = await fetch(`${BASE_URL}/api/today`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.quote, null);
    assert.deepStrictEqual(body.batch, []);
    assert.strictEqual(body.streak, 0);
  } finally {
    stopServer(proc);
  }

  cleanDb();
  proc = startServer();
  try {
    await waitForServer();
    const texts = await seedBrain();

    // grade card 1 Good -> its due moves into the future; cards 2..7 stay due today
    const g = await post("/api/cards/1/grade", { rating: 3 });
    assert.strictEqual(g.status, 200);

    // (b) today: verbatim quote, batch = most-overdue first (5 of 6 due today), deterministic
    const t1 = await (await fetch(`${BASE_URL}/api/today`)).json();
    assert.strictEqual(t1.quote.mode, "verbatim");
    assert.ok(texts.includes(t1.quote.text));
    assert.strictEqual(t1.quote.sources.length, 1);
    assert.strictEqual(t1.quote.sources[0].text, t1.quote.text);
    assert.strictEqual(t1.batch.length, 5);
    assert.deepStrictEqual(t1.batch, [2, 3, 4, 5, 6]);
    const t2 = await (await fetch(`${BASE_URL}/api/today`)).json();
    assert.deepStrictEqual(t2.batch, t1.batch); // same day -> same batch
    assert.strictEqual(t1.streak, 1); // today's review_log only

    // (c) yesterday's review -> streak 2
    stopServer(proc);
    const yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const db = new DatabaseSync(DB_PATH);
    db.prepare("INSERT INTO review_log (card_id, date, rating) VALUES (?, ?, 3)").run(2, yest);
    db.close();
    proc = startServer();
    await waitForServer();
    const t3 = await (await fetch(`${BASE_URL}/api/today`)).json();
    assert.strictEqual(t3.streak, 2);
  } finally {
    stopServer(proc);
  }

  cleanDb();
});

test("today: quiet-day seeded fill (all cards future-due)", async () => {
  cleanDb();
  const proc = startServer();
  try {
    await waitForServer();
    await seedBrain();
    // push every card into the future -> dueToday = 0 < batchSize -> seeded fill
    for (let cid = 1; cid <= 7; cid++) {
      const r = await post(`/api/cards/${cid}/grade`, { rating: 3 });
      assert.strictEqual(r.status, 200);
    }
    const a = await (await fetch(`${BASE_URL}/api/today`)).json();
    const b = await (await fetch(`${BASE_URL}/api/today`)).json();
    assert.strictEqual(a.batch.length, 5);
    assert.deepStrictEqual(b.batch, a.batch); // stable per date
    assert.ok(a.batch.every((id) => id >= 1 && id <= 7));
  } finally {
    stopServer(proc);
  }
  cleanDb();
});
