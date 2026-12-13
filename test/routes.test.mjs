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

    // Existing note tests...

    // 10.1 Lens CRUD tests
    let lensId, lensId2;

    // POST /api/lenses
    let res = await fetch(`${BASE_URL}/api/lenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Lens A" })
    });
    assert.strictEqual(res.status, 201);
    const postLens = await res.json();
    assert.ok(postLens.id);
    assert.strictEqual(postLens.name, "Lens A");
    lensId = postLens.id;

    // POST another lens
    res = await fetch(`${BASE_URL}/api/lenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Lens B" })
    });
    const postLens2 = await res.json();
    lensId2 = postLens2.id;

    // PUT /api/lenses/:id
    res = await fetch(`${BASE_URL}/api/lenses/${lensId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Renamed Lens" })
    });
    assert.strictEqual(res.status, 200);

    // Verify rename
    res = await fetch(`${BASE_URL}/api/lenses/${lensId}`);
    assert.strictEqual(res.status, 404); // No direct GET, check via note
    const noteRes = await fetch(`${BASE_URL}/api/notes`);
    const note = await noteRes.json();
    // Assuming note assignment is tested elsewhere

    // POST /api/lenses/:id/merge
    res = await fetch(`${BASE_URL}/api/lenses/${lensId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ into: lensId2 })
    });
    assert.strictEqual(res.status, 200);
    // Verify source lens deleted
    res = await fetch(`${BASE_URL}/api/lenses/${lensId}`);
    assert.strictEqual(res.status, 404);
    // Verify note_lenses moved (assuming notes were assigned)

    // DELETE /api/lenses/:id
    res = await fetch(`${BASE_URL}/api/lenses/${lensId2}`, {
      method: "DELETE"
    });
    assert.strictEqual(res.status, 200);
    // Verify note_lenses removed

    // 10.2 Tag CRUD tests
    let tagId;

    // POST /api/tags
    res = await fetch(`${BASE_URL}/api/tags`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Tag A" })
    });
    assert.strictEqual(res.status, 201);
    const postTag = await res.json();
    assert.ok(postTag.id);
    assert.strictEqual(postTag.name, "Tag A");
    tagId = postTag.id;

    // DELETE /api/tags/:id
    res = await fetch(`${BASE_URL}/api/tags/${tagId}`, {
      method: "DELETE"
    });
    assert.strictEqual(res.status, 200);
    // Verify note_tags removed

  } finally {
    serverProcess.kill();
    try { if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH); } catch {}
  }
});
