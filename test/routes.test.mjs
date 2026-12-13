import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";

const DB_PATH = "/tmp/test-second-brain.db";
const PORT = 18080;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/notes`, { method: 'GET' });
      if (res.status === 404 || res.status === 200 || res.status === 405) return true;
    } catch {
      // ignore
    }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

test("routes test suite: CRUD and offline behavior", async (t) => {
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);

  const serverProcess = spawn("node", ["serve.mjs"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_PATH,
      OLLAMA_BASE_URL: "http://127.0.0.1:1" // dead port -> forces offline
    },
    stdio: "inherit"
  });

  try {
    await waitForServer(BASE_URL);

    // 1. POST /api/notes {text}
    let res = await fetch(`${BASE_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello second brain" })
    });
    assert.strictEqual(res.status, 201);
    const postBody = await res.json();
    assert.ok(postBody.id);
    assert.strictEqual(postBody.suggest, false);
    const noteId = postBody.id;

    // Verify note row has enriched=0 in DB
    // We can check via GET /api/notes/:id or open db directly
    // Let's check via GET /api/notes/:id first

    // 2. GET /api/notes/:id
    res = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    assert.strictEqual(res.status, 200);
    const getBody = await res.json();
    assert.strictEqual(getBody.text, "Hello second brain");
    assert.deepStrictEqual(getBody.tags, []);
    assert.deepStrictEqual(getBody.lenses, []);
    assert.deepStrictEqual(getBody.links, []);
    assert.deepStrictEqual(getBody.cards, []);

    // 3. PUT /api/notes/:id {text: 'new text'}
    res = await fetch(`${BASE_URL}/api/notes/${noteId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "updated text" })
    });
    assert.strictEqual(res.status, 200);

    res = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    const updatedBody = await res.json();
    assert.strictEqual(updatedBody.text, "updated text");

    // 4. DELETE /api/notes/:id
    res = await fetch(`${BASE_URL}/api/notes/${noteId}`, {
      method: "DELETE"
    });
    assert.strictEqual(res.status, 200);

    res = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    assert.strictEqual(res.status, 404);

  } finally {
    serverProcess.kill();
    try {
      if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
    } catch {}
  }
});
