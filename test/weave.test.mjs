import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";

const DB_PATH = "/tmp/test-weave.db";
const PORT = 18088;
const MOCK = 11438;
const BASE = `http://127.0.0.1:${PORT}`;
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
      const res = await fetch(`${BASE}/api/today`);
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

// Mock Ollama: /api/tags ok; /api/chat either weaves or fails (per chatOk).
function mockOllama(port, chatOk) {
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen2.5:1.5b" }] }));
      if (req.url === "/api/chat") {
        if (chatOk) return res.end(JSON.stringify({ message: { content: "woven-line" } }));
        res.statusCode = 500;
        return res.end("{}");
      }
      res.statusCode = 404;
      res.end("{}");
    });
  }).listen(port);
}

function startServe() {
  return spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: `http://127.0.0.1:${MOCK}` },
    cwd: ROOT, stdio: "ignore",
  });
}

test("today: online weaves quote with cited sources (mock Ollama)", async () => {
  clean();
  const mock = mockOllama(MOCK, true);
  const proc = startServe();
  try {
    await waitForServer();
    const r = await post("/api/notes", { text: "weave me" });
    assert.strictEqual(r.status, 201);
    const t = await (await fetch(`${BASE}/api/today`)).json();
    assert.strictEqual(t.quote.mode, "woven");
    assert.strictEqual(t.quote.text, "woven-line");
    assert.strictEqual(t.quote.sources.length, 1);
    assert.strictEqual(t.quote.sources[0].id, r.body.id);
    assert.strictEqual(t.quote.sources[0].text, "weave me");
  } finally {
    proc.kill("SIGKILL");
    mock.close();
  }
});

test("today: chat failure falls back to verbatim (mock Ollama)", async () => {
  clean();
  const mock = mockOllama(MOCK, false);
  const proc = startServe();
  try {
    await waitForServer();
    const r = await post("/api/notes", { text: "verbatim me" });
    assert.strictEqual(r.status, 201);
    const t = await (await fetch(`${BASE}/api/today`)).json();
    assert.strictEqual(t.quote.mode, "verbatim");
    assert.strictEqual(t.quote.text, "verbatim me");
    assert.strictEqual(t.quote.sources[0].id, r.body.id);
  } finally {
    proc.kill("SIGKILL");
    mock.close();
  }
});
