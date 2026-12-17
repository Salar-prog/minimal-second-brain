import { spawn } from "node:child_process";

const DEFAULT_URL = "http://127.0.0.1:11434";

function getUrl() {
  return process.env.OLLAMA_BASE_URL || DEFAULT_URL;
}

async function safeFetch(path, options = {}, timeoutMs = 2000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(getUrl() + path, { ...options, signal: controller.signal });
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(id);
  }
}

export async function isOnline() {
  const data = await safeFetch("/api/tags");
  return data !== null;
}

export async function listModels() {
  const data = await safeFetch("/api/tags");
  return data?.models || [];
}

export async function embed(model, input) {
  // 30 s: first-time model loads/pulls are slow; probes above stay at 2 s
  const data = await safeFetch("/api/embed", {
    method: "POST",
    body: JSON.stringify({ model, input })
  }, 30000);
  if (!data) return null;
  // Ollama >= v0.40 /api/embed replies {embeddings: [[...]]}; older versions reply {embedding: [...]}.
  // Normalize so consumers always read data.embedding.
  const vec = Array.isArray(data.embedding) ? data.embedding : data.embeddings?.[0];
  return Array.isArray(vec) ? { embedding: vec } : null;
}

export async function chat(model, prompt) {
  return safeFetch("/api/chat", {
    method: "POST",
    body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], stream: false })
  }, 30000);
}

// Deprecated in Task 5: probeServer, tag. Keeping exports for compatibility if needed.
export function probeServer() {
  return spawn("ollama", ["serve"], { detached: true, stdio: "ignore" }).unref();
}
export async function tag(url = getUrl()) {
  const data = await safeFetch("/api/tags");
  return data || { error: "failed", status: 500 };
}

export default { isOnline, listModels, embed, chat, probeServer, tag };
