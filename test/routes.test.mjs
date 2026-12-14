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
    let response = await fetch(`${BASE_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello second brain" })
    });
    assert.strictEqual(response.status, 201);
    const postBody = await response.json();
    assert.ok(postBody.id);
    assert.strictEqual(postBody.suggest, false);
    const noteId = postBody.id;

    // 2. GET /api/notes/:id
    response = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    assert.strictEqual(response.status, 200);
    const getBody = await response.json();
    assert.strictEqual(getBody.text, "Hello second brain");
    assert.deepStrictEqual(getBody.tags, []);
    assert.deepStrictEqual(getBody.lenses, []);
    assert.deepStrictEqual(getBody.links, []);
    assert.deepStrictEqual(getBody.cards, []);

    // 3. PUT /api/notes/:id {text: 'new text'}
    response = await fetch(`${BASE_URL}/api/notes/${noteId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "updated text" })
    });
    assert.strictEqual(response.status, 200);

    response = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    const updatedBody = await response.json();
    assert.strictEqual(updatedBody.text, "updated text");

    // 4. DELETE /api/notes/:id
    response = await fetch(`${BASE_URL}/api/notes/${noteId}`, {
      method: "DELETE"
    });
    assert.strictEqual(response.status, 200);

    response = await fetch(`${BASE_URL}/api/notes/${noteId}`);
    assert.strictEqual(response.status, 404);

    // 10.1 Lens CRUD tests
    let lensId, lensId2;

    // POST /api/lenses
    response = await fetch(`${BASE_URL}/api/lenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Lens A" })
    });
    assert.strictEqual(response.status, 201);
    const postLens = await response.json();
    assert.ok(postLens.id);
    assert.strictEqual(postLens.name, "Lens A");
    lensId = postLens.id;

    // POST another lens
    response = await fetch(`${BASE_URL}/api/lenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Lens B" })
    });
    const postLens2 = await response.json();
    lensId2 = postLens2.id;

    // PUT /api/lenses/:id
    response = await fetch(`${BASE_URL}/api/lenses/${lensId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Renamed Lens" })
    });
    assert.strictEqual(response.status, 200);

    // POST /api/lenses/:id/merge
    response = await fetch(`${BASE_URL}/api/lenses/${lensId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ into: lensId2 })
    });
    assert.strictEqual(response.status, 200);

    // DELETE /api/lenses/:id
    response = await fetch(`${BASE_URL}/api/lenses/${lensId2}`, {
      method: "DELETE"
    });
    assert.strictEqual(response.status, 200);

    // 10.2 Tag CRUD tests
    let tagId;

    // POST /api/tags
    response = await fetch(`${BASE_URL}/api/tags`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Tag A" })
    });
    assert.strictEqual(response.status, 201);
    const postTag = await response.json();
    assert.ok(postTag.id);
    assert.strictEqual(postTag.name, "Tag A");
    tagId = postTag.id;

    // DELETE /api/tags/:id
    response = await fetch(`${BASE_URL}/api/tags/${tagId}`, {
      method: "DELETE"
    });
    assert.strictEqual(response.status, 200);

    // 11. Card operations tests
    let cardIdForCard, noteIdForCard;

    // Create a note and a draft card
    response = await fetch(`${BASE_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Note for card test" })
    });
    assert.strictEqual(response.status, 201);
    const noteForCard = await response.json();
    noteIdForCard = noteForCard.id;

    // Create a draft card
    response = await fetch(`${BASE_URL}/api/notes/${noteIdForCard}/card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: "Q?", a: "A" })
    });
    assert.strictEqual(response.status, 201);
    const cardForCard = await response.json();
    cardIdForCard = cardForCard.id;

    // Promote draft card to active
    response = await fetch(`${BASE_URL}/api/cards/${cardIdForCard}/promote`, { method: "POST" });
    assert.strictEqual(response.status, 200);
    const promotedForCard = await response.json();
    assert.strictEqual(promotedForCard.status, "active");
    assert.ok(promotedForCard.srs);
    assert.ok(promotedForCard.due);
    // Verify due is today (ISO date)
    const dueDate = new Date(promotedForCard.due);
    const today = new Date();
    assert.equal(dueDate.getDate(), today.getDate());
    assert.equal(dueDate.getMonth(), today.getMonth());
    assert.equal(dueDate.getFullYear(), today.getFullYear());

    // Grade Good on active card
    response = await fetch(`${BASE_URL}/api/cards/${cardIdForCard}/grade`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: 3 }) // Good = 3
    });
    assert.strictEqual(response.status, 200);
    const gradedForCard = await response.json();
    assert.strictEqual(gradedForCard.rating, "Good");
    assert.ok(gradedForCard.log);
    assert.ok(gradedForCard.due);
    // Verify due is in the future
    const dueAfter = new Date(gradedForCard.due);
    assert.ok(dueAfter > new Date());

    // Verify review_log row exists
    const logRes = await fetch(`${BASE_URL}/api/notes/${noteIdForCard}`);
    const noteWithLog = await logRes.json();
    assert.ok(noteWithLog.cards);
    assert.ok(noteWithLog.cards.some(c => c.id === cardIdForCard && c.review_log && c.review_log.length > 0));

    // GET /api/cards?deck=all lists active cards
    response = await fetch(`${BASE_URL}/api/cards?deck=all`);
    assert.strictEqual(response.status, 200);
    const allCards = await response.json();
    assert.ok(Array.isArray(allCards));
    assert.ok(allCards.some(c => c.id === cardIdForCard && c.status === "active"));

    // Create a lens and associate note to test lens deck
    response = await fetch(`${BASE_URL}/api/lenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Test Lens for Card" })
    });
    assert.strictEqual(response.status, 201);
    const lensForCard = await response.json();
    // Associate note with lens
    response = await fetch(`${BASE_URL}/api/notes/${noteIdForCard}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lenses: [lensForCard.name] })
    });
    assert.strictEqual(response.status, 200);

    // GET /api/cards?deck=lens:<id> lists cards for that lens
    response = await fetch(`${BASE_URL}/api/cards?deck=lens:${lensForCard.id}`);
    assert.strictEqual(response.status, 200);
    const lensCards = await response.json();
    assert.ok(Array.isArray(lensCards));
    assert.ok(lensCards.some(c => c.id === cardIdForCard));

  } finally {
    serverProcess.kill();
    try { if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH); } catch {}
    // Clean up WAL/SHM files that can cause disk I/O errors on next run
    try { fs.unlinkSync(DB_PATH + "-wal"); } catch {}
    try { fs.unlinkSync(DB_PATH + "-shm"); } catch {}
  }
});