import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = "/tmp/test-enrich.db";
const PORT = 18086;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = "/home/a/projects/experiment/second-brain";

function clean() {
  for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) {
    try { fs.unlinkSync(f); } catch {}
  }
}

async function waitForServer(url, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status === 200 || res.status === 404) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

const post = (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

// Mock Ollama: embeddings keyed off content so "apple" notes are similar, "banana" orthogonal
function mockOllama(port) {
  const vec = (seed) => { const v = new Float32Array(384); v[seed] = 1; return Array.from(v); };
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "nomic-embed-text" }] }));
      if (req.url === "/api/embed") {
        const text = JSON.parse(body || "{}").input || "";
        const seed = text.includes("apple") ? 0 : text.includes("banana") ? 1 : 2;
        return res.end(JSON.stringify({ embeddings: [vec(seed)] }));
      }
      res.statusCode = 404; res.end("{}");
    });
  }).listen(port);
}

test("enrich offline: note stays un-enriched, no links (Ollama down)", async () => {
  clean();
  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" },
    cwd: ROOT, stdio: "ignore",
  });
  try {
    await waitForServer(`${BASE}/api/notes`);
    const created = await post("/api/notes", { text: "offline enrich probe" });
    assert.strictEqual(created.status, 201);
    const out = await post(`/api/notes/${created.body.id}/enrich`, {});
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.enriched, 0);
    const note = await (await fetch(`${BASE}/api/notes/${created.body.id}`)).json();
    assert.strictEqual(note.enriched, 0);
    const db = new DatabaseSync(DB_PATH);
    assert.strictEqual(db.prepare("SELECT COUNT(*) c FROM links").get().c, 0);
    db.close();
  } finally {
    proc.kill();
  }
  clean();
});

test("enrich online: capture auto-enriches, top-4 links persist, graph gets semantic edge", async () => {
  clean();
  const mock = mockOllama(11436);
  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:11436" },
    cwd: ROOT, stdio: "ignore",
  });
  try {
    await waitForServer(`${BASE}/api/notes`);
    for (const text of ["apple pie recipe", "apple crumble notes", "banana split idea"]) {
      assert.strictEqual((await post("/api/notes", { text })).status, 201);
    }
    // capture fires enrich fire-and-forget; poll until all enriched
    const start = Date.now();
    let all;
    while (Date.now() - start < 10000) {
      all = await Promise.all([1, 2, 3].map(async (i) => (await (await fetch(`${BASE}/api/notes/${i}`)).json()).enriched === 1));
      if (all.every(Boolean)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(all.every(Boolean), "all notes auto-enriched");

    // links table persisted (apple pair cosine 1.0 >= 0.35; banana orthogonal -> no link)
    const db = new DatabaseSync(DB_PATH);
    const links = db.prepare("SELECT a, b, score FROM links ORDER BY a, b").all();
    db.close();
    assert.strictEqual(links.length, 1);
    assert.strictEqual(links[0].a, 1);
    assert.strictEqual(links[0].b, 2);
    assert.ok(links[0].score > 0.9);

    // graph route surfaces the semantic edge
    const g = await (await fetch(`${BASE}/api/graph`)).json();
    assert.strictEqual(g.nodes.length, 3);
    assert.strictEqual(g.edges.length, 1);
    assert.deepStrictEqual([g.edges[0].a, g.edges[0].b], [1, 2]);
    assert.strictEqual(g.edges[0].score, 1);

    // explicit enrich on an already-enriched note is idempotent-ok
    const out = await post("/api/notes/1/enrich", {});
    assert.strictEqual(out.body.enriched, 1);
  } finally {
    proc.kill();
    mock.close();
  }
  clean();
});

test("enrich: embedding slower than 2 s still enriches (slow mock Ollama)", async () => {
  clean();
  const slowVec = () => { const v = new Float32Array(384); v[7] = 1; return Array.from(v); };
  // /api/tags is instant; /api/embed answers after 3 s (the old 2 s abort would kill it)
  const slowMock = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "nomic-embed-text" }] }));
      if (req.url === "/api/embed") {
        setTimeout(() => res.end(JSON.stringify({ embeddings: [slowVec()] })), 3000);
        return;
      }
      res.statusCode = 404; res.end("{}");
    });
  }).listen(11439);
  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:11439" },
    cwd: ROOT, stdio: "ignore",
  });
  try {
    await waitForServer(`${BASE}/api/notes`);
    assert.strictEqual((await post("/api/notes", { text: "slow enrich probe" })).status, 201);
    let enriched;
    const start = Date.now();
    while (Date.now() - start < 15000) {
      enriched = (await (await fetch(`${BASE}/api/notes/1`)).json()).enriched;
      if (enriched === 1) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.strictEqual(enriched, 1, "a slow embed (3 s) still enriches the note");
  } finally {
    proc.kill();
    slowMock.close();
  }
  clean();
});
