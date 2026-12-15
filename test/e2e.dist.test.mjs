import { spawn } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert";

const PORT = 18091;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = "/tmp/e2e-dist.db";

// Cleanup old DB
if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);

const proc = spawn("node", ["serve.mjs"], {
  env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" },
  stdio: "ignore"
});

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function run() {
  await sleep(1000); // Boot
  try {
    // 1. Verify API Integration
    const res = await fetch(`${BASE}/api/ollama`);
    assert.equal(res.status, 200, "API /api/ollama integration failed");

    // 2. Verify Database + SRS Logic
    const noteRes = await fetch(`${BASE}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "E2E test note" })
    });
    const { id } = await noteRes.json();
    assert.ok(id, "POST /api/notes failed");

    const cardRes = await fetch(`${BASE}/api/notes/${id}/card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: "Q", a: "A" })
    });
    const card = await cardRes.json();
    assert.equal(card.status, "draft", "SRS card creation integration failed");

    console.log("E2E Distribution Test: PASS");
  } finally {
    proc.kill();
    if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  }
}

run().catch(e => { console.error(e); process.exit(1); });
