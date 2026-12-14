import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";

const DB_PATH = "/tmp/test-ui.db";
const PORT = 18083;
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
      const res = await fetch(`${BASE}/`);
      if (res.status === 200 || res.status === 404) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

test("GET / serves the single-file UI (Ollama down)", async () => {
  clean();
  const proc = spawn("node", ["serve.mjs"], { env: ENV, cwd: ROOT, stdio: "ignore" });
  try {
    await waitForServer();

    const res = await fetch(`${BASE}/`);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/);
    const html = await res.text();
    assert.match(html, /#\/today/);
    assert.match(html, /#\/search/);
    assert.match(html, /#\/cards/);
    assert.match(html, /#\/graph/);
    assert.match(html, /#\/settings/);
    assert.match(html, /<\/html>/);

    // cards view: drafts deck (UI lists drafts with promote)
    const note = await (await fetch(`${BASE}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "ui smoke note" }),
    })).json();
    const card = await (await fetch(`${BASE}/api/notes/${note.id}/card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: "Q?", a: "A?" }),
    })).json();
    assert.strictEqual(card.status, "draft");
    const drafts = await (await fetch(`${BASE}/api/cards?deck=drafts`)).json();
    assert.deepStrictEqual(drafts.map((d) => d.id), [card.id]);
  } finally {
    proc.kill();
  }
  clean();
});
