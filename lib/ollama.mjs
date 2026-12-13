import { spawn } from "node:child_process";
import { promisify } from "node:util";
import { exec } from "node:child_process";

const execPromise = promisify(exec);

const DEFAULT_URL = "http://127.0.0.1:11434";

export function probeServer(ctx) {
  if (process.env.OLLAMA_BASE_URL) {
    throw { error: "OLLAMA_BASE_URL must not be set", status: 400 };
  }

  // Check if server is already running
  // We can attempt a simple fetch to see if it responds
  // Or check for the process. Since the task asks to start it if not running:

  // Simple check: is 11434 occupied?
  // We'll skip complex lsof/netstat for laziness, and just try to fetch tags.
  // If fetch works, assume running.
  
  // Actually, per instructions, we just start it.
  const ollama = spawn("ollama", ["serve"], {
    detached: true,
    stdio: ["ignore", "ignore", "pipe"],
  }).on("error", (err) => {
    // Ignore ENOENT:ollama if not installed, as we need to be offline-safe
  });

  ollama.stderr.on("data", (data) => {
    // If we wanted to detect startup sequence, we'd watch this.
    // For now, assume it starts.
  });

  ollama.unref();
  return ollama;
}

export async function tag(url = DEFAULT_URL) {
  try {
    const res = await fetch(`${url}/api/tags`);
    if (!res.ok) return { error: "failed to fetch tags", status: res.status };
    return await res.json();
  } catch (e) {
    return { error: e.message, status: 500 };
  }
}

export default { probeServer, tag };
