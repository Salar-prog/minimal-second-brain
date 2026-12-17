import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { isOnline, listModels, embed, chat } from "../lib/ollama.mjs";

test("offline ollama returns null/empty", async () => {
  const old = process.env.OLLAMA_BASE_URL;
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  try {
    assert.equal(await isOnline(), false);
    assert.deepEqual(await listModels(), []);
    assert.equal(await embed("m", ["t"]), null);
    assert.equal(await chat("m", "p"), null);
  } finally {
    process.env.OLLAMA_BASE_URL = old;
  }
});

test("fake ollama returns data", async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: "m1" }] }));
    } else if (req.url === "/api/embed") {
      res.end(JSON.stringify({ embeddings: [[0.1]], model: "m" }));
    } else if (req.url === "/api/chat") {
      res.end(JSON.stringify({ message: { content: "hi" } }));
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const old = process.env.OLLAMA_BASE_URL;
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${port}`;

  try {
    assert.equal(await isOnline(), true);
    assert.deepEqual(await listModels(), [{ name: "m1" }]);
    assert.deepEqual(await embed("m", ["t"]), { embedding: [0.1] }); // normalized from v0.40 {embeddings: [[...]]}
    assert.deepEqual(await chat("m", "p"), { message: { content: "hi" } });
  } finally {
    process.env.OLLAMA_BASE_URL = old;
    server.close();
  }
});

test("embed normalizes the legacy singular {embedding: [...]} shape", async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/api/tags") res.end(JSON.stringify({ models: [] }));
    else res.end(JSON.stringify({ embedding: [0.2] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const old = process.env.OLLAMA_BASE_URL;
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${port}`;
  try {
    assert.deepEqual(await embed("m", "t"), { embedding: [0.2] });
  } finally {
    process.env.OLLAMA_BASE_URL = old;
    server.close();
  }
});
