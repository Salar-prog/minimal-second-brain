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

    // 5. POST /api/notes/:id/confirm
    // First, recreate a note
    res = await fetch(`${BASE_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Note for confirm" })
    });
    const { id: newId } = await res.json();

    // Use raw DB access to insert suggested lens and tag
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(DB_PATH);
    db.exec("INSERT INTO lenses (name) VALUES ('L1')");
    db.exec("INSERT INTO tags (name) VALUES ('T1')");
    const l1 = db.prepare("SELECT id FROM lenses WHERE name = 'L1'").get().id;
    const t1 = db.prepare("SELECT id FROM tags WHERE name = 'T1'").get().id;
    db.prepare("INSERT INTO note_lenses (note_id, lens_id, suggested) VALUES (?, ?, 1)").run(newId, l1);
    db.prepare("INSERT INTO note_tags (note_id, tag_id, suggested) VALUES (?, ?, 1)").run(newId, t1);
    db.close();

    res = await fetch(`${BASE_URL}/api/notes/${newId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lenses: ["L1", "L2"],
        tags: ["T1", "T2"],
        pinned: ["T1"] // Expecting tag names or IDs? Spec says "pinned IDs" or "pinned: [2, 3]". Let's check spec.
        // Task description says: "pinned": [2, 3] and "Apply pinned IDs to note_tags rows".
        // But it also says payload: { lenses, tags, pinned }.
        // Wait, if I send tag names in "tags", how do I know the IDs for "pinned"?
        // Usually "pinned" in these payloads might refer to names if tags are strings.
        // Let's re-read: "Apply pinned IDs to note_tags rows."
        // If the payload has "pinned": [2, 3], then they are IDs. 
        // But how does the caller know the IDs? 
        // The GET /api/notes/:id returns tags with names. It doesn't return tag IDs.
        // Wait, let's check serve.mjs GET /api/notes/:id again.
      })
    });
    // Actually, task 7.1 example payload has: "pinned": [2, 3].
    // And 7.2 says: "Apply pinned IDs to note_tags rows."
    // I will use IDs for now as per example. 
    // But I need to know the IDs in my test.
    
    // Let's refine the test once I see what I can get from the DB.
    
    res = await fetch(`${BASE_URL}/api/notes/${newId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lenses: ["L1", "L2"],
        tags: ["T1", "T2"],
        pinned: [t1] 
      })
    });
    assert.strictEqual(res.status, 200);

    // Verify
    res = await fetch(`${BASE_URL}/api/notes/${newId}`);
    const confirmed = await res.json();
    assert.strictEqual(confirmed.lenses.length, 2);
    assert.ok(confirmed.lenses.every(l => l.suggested === 0));
    assert.strictEqual(confirmed.tags.length, 2);
    assert.ok(confirmed.tags.find(t => t.name === 'T1').pinned === 1);
    assert.ok(confirmed.tags.find(t => t.name === 'T2').pinned === 0);
    assert.strictEqual(confirmed.cards.length, 1);
    assert.strictEqual(confirmed.cards[0].status, 'draft');

    // Idempotent test
    res = await fetch(`${BASE_URL}/api/notes/${newId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lenses: ["L1", "L2"],
        tags: ["T1", "T2"],
        pinned: [t1]
      })
    });
    assert.strictEqual(res.status, 200);
    res = await fetch(`${BASE_URL}/api/notes/${newId}`);
    const confirmed2 = await res.json();
    assert.strictEqual(confirmed2.lenses.length, 2);
    assert.strictEqual(confirmed2.tags.length, 2);
    assert.strictEqual(confirmed2.cards.length, 1);

    // 6. POST /api/notes/:id/card
    res = await fetch(`${BASE_URL}/api/notes/${newId}/card`, {
      method: "POST"
    });
    assert.strictEqual(res.status, 201);
    res = await fetch(`${BASE_URL}/api/notes/${newId}`);
    const withTwoCards = await res.json();
    assert.strictEqual(withTwoCards.cards.length, 2);

  } finally {
    serverProcess.kill();
    try {
      if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
    } catch {}
  }
});
