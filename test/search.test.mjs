import test from "node:test";
import assert from "node:assert";
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = "/tmp/test-search.db";
const PORT = 18081;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/search`, { method: 'GET' });
      if (res.status === 200 || res.status === 400 || res.status === 404) return true;
    } catch { }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

test("search: keyword fallback", async () => {
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  const db = new DatabaseSync(DB_PATH);
  db.exec("CREATE TABLE notes(id INTEGER PRIMARY KEY, text TEXT, created_at TEXT, embedding BLOB, enriched INTEGER)");
  db.prepare("INSERT INTO notes (text, created_at, enriched) VALUES (?, ?, 0)").run("hello world", "2026-12-13T10:00:00Z");
  db.prepare("INSERT INTO notes (text, created_at, enriched) VALUES (?, ?, 0)").run("goodbye moon", "2026-12-13T10:01:00Z");
  db.close();

  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" },
    cwd: "/home/a/projects/experiment/second-brain"
  });

  try {
    await waitForServer(BASE_URL);
    const res = await fetch(`${BASE_URL}/api/search?q=hello`);
    const body = await res.json();
    assert.strictEqual(body.mode, "keyword");
    assert.strictEqual(body.results.length, 1);
    assert.strictEqual(body.results[0].text, "hello world");
    assert.ok(body.results[0].score > 0);
  } finally {
    proc.kill();
    if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  }
});

test("search: semantic search", async () => {
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  const db = new DatabaseSync(DB_PATH);
  db.exec("CREATE TABLE notes(id INTEGER PRIMARY KEY, text TEXT, created_at TEXT, embedding BLOB, enriched INTEGER)");
  
  // Fake embedding: [1, 0, 0, ...]
  const emb = new Float32Array(384);
  emb[0] = 1.0;
  db.prepare("INSERT INTO notes (text, created_at, embedding, enriched) VALUES (?, ?, ?, 1)")
    .run("semantic note", "2026-12-13T10:00:00Z", Buffer.from(emb.buffer));
  db.close();

  // Mock Ollama server
  const mockOllama = http.createServer((req, res) => {
    if (req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: "m1" }] }));
    } else if (req.url === "/api/embed") {
      const qEmb = new Float32Array(384);
      qEmb[0] = 1.0; // Perfect match
      res.end(JSON.stringify({ embeddings: [Array.from(qEmb)] }));
    }
  }).listen(11435);

  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:11435" },
    cwd: "/home/a/projects/experiment/second-brain"
  });

  try {
    await waitForServer(BASE_URL);
    const res = await fetch(`${BASE_URL}/api/search?q=query`);
    const body = await res.json();
    assert.strictEqual(body.mode, "semantic");
    assert.strictEqual(body.results.length, 1);
    assert.strictEqual(body.results[0].text, "semantic note");
    assert.strictEqual(body.results[0].score, 1.0);
  } finally {
    proc.kill();
    mockOllama.close();
    if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  }
});