import { spawn } from "node:child_process";

const DEFAULT_URL = "http://127.0.0.1:11434";

function getUrl() {
  return process.env.OLLAMA_BASE_URL || DEFAULT_URL;
}

async function safeFetch(path, options = {}) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 2000);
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
  return safeFetch("/api/embed", {
    method: "POST",
    body: JSON.stringify({ model, input })
  });
}

export async function chat(model, prompt) {
  return safeFetch("/api/chat", {
    method: "POST",
    body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], stream: false })
  });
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
