import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = "/tmp/test-graph.db";
const PORT = 18085;
const BASE = `http://127.0.0.1:${PORT}`;
const ENV = { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" };
const ROOT = "/home/a/projects/experiment/second-brain";

function clean() {
  for (const f of [DB_PATH, DB_PATH + "-wal", DB_PATH + "-shm"]) {
    try { fs.unlinkSync(f); } catch {}
  }
}

async function waitForServer(timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/graph`);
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
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("graph: nodes + deterministic lens/pinned-tag edges (spec §5.2, Ollama down)", async () => {
  clean();
  const proc = spawn("node", ["serve.mjs"], { env: ENV, cwd: ROOT, stdio: "ignore" });
  try {
    await waitForServer();

    // empty brain -> empty graph
    let g = await (await fetch(`${BASE}/api/graph`)).json();
    assert.deepStrictEqual(g, { nodes: [], edges: [] });

    for (const text of ["graph note one", "graph note two"]) {
      const r = await post("/api/notes", { text });
      assert.strictEqual(r.status, 201);
      // confirm with shared lens + tag, nothing pinned yet
      assert.strictEqual((await post(`/api/notes/${r.body.id}/confirm`, { lenses: ["work"], tags: ["hot"] })).status, 200);
    }

    // shared lens only -> sharedCount 1 -> score 0.5 + 0.1 = 0.6
    g = await (await fetch(`${BASE}/api/graph`)).json();
    assert.strictEqual(g.nodes.length, 2);
    for (const n of g.nodes) {
      assert.strictEqual(n.lens, "work");
      assert.strictEqual(n.tagCount, 1);
      assert.ok(n.id >= 1 && n.id <= 2);
    }
    assert.strictEqual(g.edges.length, 1);
    assert.strictEqual(g.edges[0].score, 0.6);
    const ids = g.nodes.map((n) => n.id).sort((x, y) => x - y);
    assert.deepStrictEqual([g.edges[0].a, g.edges[0].b].sort((x, y) => x - y), ids);

    // pin "hot" on both notes -> sharedCount 2 -> score 0.7
    const db = new DatabaseSync(DB_PATH);
    const tagId = db.prepare("SELECT id FROM tags WHERE name = 'hot'").get().id;
    db.close();
    for (const id of ids) {
      assert.strictEqual((await post(`/api/notes/${id}/confirm`, { pinned: [tagId] })).status, 200);
    }
    g = await (await fetch(`${BASE}/api/graph`)).json();
    assert.strictEqual(g.edges.length, 1);
    assert.strictEqual(g.edges[0].score, 0.7);

    // determinism: same data -> same graph
    assert.deepStrictEqual(await (await fetch(`${BASE}/api/graph`)).json(), g);
  } finally {
    proc.kill();
  }
  clean();
});

test("graph: links-table edge wins over deterministic, max wins (spec §5.2)", async () => {
  clean();
  const proc = spawn("node", ["serve.mjs"], { env: ENV, cwd: ROOT, stdio: "ignore" });
  try {
    await waitForServer();
    for (const text of ["merge edge one", "merge edge two"]) {
      const r = await post("/api/notes", { text });
      assert.strictEqual(r.status, 201);
      assert.strictEqual((await post(`/api/notes/${r.body.id}/confirm`, { lenses: ["work"] })).status, 200);
    }
    // deterministic lens edge is 0.6; links row 0.8 must win
    const db = new DatabaseSync(DB_PATH);
    db.prepare("INSERT INTO links (a, b, score) VALUES (1, 2, 0.8)").run();
    db.close();

    const g = await (await fetch(`${BASE}/api/graph`)).json();
    assert.strictEqual(g.edges.length, 1);
    assert.strictEqual(g.edges[0].score, 0.8);
  } finally {
    proc.kill();
  }
  clean();
});
