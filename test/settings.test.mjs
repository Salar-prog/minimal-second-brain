import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";

const DB_PATH = "/tmp/test-settings.db";
const PORT = 18087;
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
      const res = await fetch(`${BASE}/api/settings`);
      if (res.status === 200 || res.status === 404) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Server failed to start");
}

const put = (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

function mockOllama(port) {
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "nomic-embed-text" }, { name: "m-x" }] }));
      if (req.url === "/api/embed") {
        const { model, input } = JSON.parse(body || "{}");
        const v = new Float32Array(384);
        v[0] = 1;
        v[5] = model === "m-x" ? 1 : 0; // model-distinguishable vector
        return res.end(JSON.stringify({ embeddings: [Array.from(v)] }));
      }
      res.statusCode = 404; res.end("{}");
    });
  }).listen(port);
}

test("settings: defaults, persist, offline ollama status (Ollama down)", async () => {
  clean();
  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:1" },
    cwd: ROOT, stdio: "ignore",
  });
  try {
    await waitForServer();
    let s = await (await fetch(`${BASE}/api/settings`)).json();
    assert.deepStrictEqual(s, { embedModel: "nomic-embed-text", chatModel: "qwen2.5:1.5b", batchSize: 5 });

    const out = await put("/api/settings", { batchSize: 7 });
    assert.strictEqual(out.status, 200);
    s = await (await fetch(`${BASE}/api/settings`)).json();
    assert.strictEqual(s.batchSize, 7);

    const o = await (await fetch(`${BASE}/api/ollama`)).json();
    assert.deepStrictEqual(o, {
      online: false, models: [],
      embedModel: "nomic-embed-text", embedReady: false,
      chatModel: "qwen2.5:1.5b", chatReady: false,
    });
  } finally {
    proc.kill();
  }
  clean();
});

test("settings: changing embedModel queues re-embed via backfill (mock Ollama)", async () => {
  clean();
  const mock = mockOllama(11437);
  const ENV = { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:11437" };

  let proc = spawn("node", ["serve.mjs"], { env: ENV, cwd: ROOT, stdio: "ignore" });
  await waitForServer();
  await fetch(`${BASE}/api/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "seednote" }) });
  // capture auto-enriches with the default model
  const poll = async (fn, ms = 10000) => {
    const start = Date.now();
    let ok;
    while (Date.now() - start < ms) {
      ok = await fn();
      if (ok) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return ok;
  };
  assert.ok(await poll(async () => (await (await fetch(`${BASE}/api/notes/1`)).json()).enriched === 1));
  assert.strictEqual((await (await fetch(`${BASE}/api/notes/1`)).json()).embed_model, "nomic-embed-text");

  // change model -> queue re-embed: note resets
  await put("/api/settings", { embedModel: "m-x" });
  const reset = await (await fetch(`${BASE}/api/notes/1`)).json();
  assert.strictEqual(reset.enriched, 0);
  assert.strictEqual(reset.embed_model, null);

  // restart -> backfill runs on boot -> re-enriched with the new model
  proc.kill();
  await new Promise((r) => setTimeout(r, 300));
  proc = spawn("node", ["serve.mjs"], { env: ENV, cwd: ROOT, stdio: "ignore" });
  await waitForServer();
  const re = await poll(async () => (await (await fetch(`${BASE}/api/notes/1`)).json()).enriched === 1);
  assert.ok(re, "re-enriched after model change");
  assert.strictEqual((await (await fetch(`${BASE}/api/notes/1`)).json()).embed_model, "m-x");

  const o = await (await fetch(`${BASE}/api/ollama`)).json();
  assert.strictEqual(o.online, true);
  assert.deepStrictEqual(o.models, ["nomic-embed-text", "m-x"]);
  try {
    assert.strictEqual(o.embedModel, "m-x");
    assert.strictEqual(o.embedReady, true);
    assert.strictEqual(o.chatModel, "qwen2.5:1.5b");
    assert.strictEqual(o.chatReady, false);
    // point the chat model at one that exists -> ready
    await put("/api/settings", { chatModel: "m-x" });
    assert.strictEqual((await (await fetch(`${BASE}/api/ollama`)).json()).chatReady, true);
  } finally {
    proc.kill();
    mock.close();
  }
  clean();
});

test("settings: Ollama tagged model names (:latest) count as ready (mock Ollama)", async () => {
  clean();
  // real Ollama /api/tags reports "nomic-embed-text:latest", not the bare name
  const mock = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "nomic-embed-text:latest" }] }));
      res.statusCode = 404; res.end("{}");
    });
  }).listen(11440);
  const proc = spawn("node", ["serve.mjs"], {
    env: { ...process.env, PORT: String(PORT), DB_PATH, OLLAMA_BASE_URL: "http://127.0.0.1:11440" },
    cwd: ROOT, stdio: "ignore",
  });
  try {
    await waitForServer();
    const o = await (await fetch(`${BASE}/api/ollama`)).json();
    assert.strictEqual(o.online, true);
    assert.deepStrictEqual(o.models, ["nomic-embed-text:latest"]);
    // default settings embedModel is the untagged base name — the tag must not block readiness
    assert.strictEqual(o.embedReady, true, "untagged default matches a :latest-tagged model");
  } finally {
    proc.kill();
    mock.close();
  }
  clean();
});
