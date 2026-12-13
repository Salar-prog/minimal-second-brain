import http from "node:http";
import dbLib from "./lib/db.mjs";
import ollama from "./lib/ollama.mjs";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const DB_PATH = process.env.DB_PATH || "./brain.db";

const db = dbLib.open(DB_PATH);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method;

  function sendJson(status, data) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }

  async function parseBody() {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); }
      });
      req.on("error", reject);
    });
  }

  try {
    // Existing routes...

    // POST /api/lenses
    if (method === "POST" && pathname === "/api/lenses") {
      const { name } = await parseBody();
      if (!name || typeof name !== "string") return sendJson(400, { error: "name is required" });
      const stmt = db.prepare("INSERT INTO lenses (name) VALUES (?)");
      const result = stmt.run(name);
      const id = Number(result.lastInsertRowid);
      sendJson(201, { id, name });
    }

    // PUT /api/lenses/:id
    const lensMatch = pathname.match(/^\/api\/lenses\/(\d+)$/);
    if (method === "PUT" && lensMatch) {
      const id = parseInt(lensMatch[1], 10);
      const { name } = await parseBody();
      if (typeof name !== "string") return sendJson(400, { error: "name is required" });
      const stmt = db.prepare("UPDATE lenses SET name = ? WHERE id = ?");
      const result = stmt.run(name, id);
      if (result.changes === 0) return sendJson(404, { error: "lens not found" });
      sendJson(200, { id, name });
    }

    // POST /api/lenses/:id/merge
    if (method === "POST" && pathname.match(/^\/api\/lenses\/(\d+)\/merge$/)) {
      const id = parseInt(pathname.split("/")[3], 10);
      const { into: targetId } = await parseBody();
      if (!targetId) return sendJson(400, { error: "targetId is required" });

      db.exec("BEGIN TRANSACTION");
      try {
        // Move note_lenses from id to targetId, dedupe
        db.prepare("DELETE FROM note_lenses WHERE lens_id = ? AND note_id IN (SELECT note_id FROM note_lenses WHERE lens_id = ?)")
          .run(targetId, id);
        db.prepare("UPDATE note_lenses SET lens_id = ? WHERE lens_id = ?")
          .run(targetId, id);
        db.prepare("DELETE FROM lenses WHERE id = ?")
          .run(id);
        db.exec("COMMIT");
        sendJson(200, { ok: true });
      } catch (e) {
        db.exec("ROLLBACK");
        sendJson(500, { error: e.message });
      }
    }

    // DELETE /api/lenses/:id
    if (method === "DELETE" && lensMatch) {
      const id = parseInt(lensMatch[1], 10);
      db.prepare("DELETE FROM note_lenses WHERE lens_id = ?")
        .run(id);
      sendJson(200, { ok: true });
    }

    // POST /api/tags
    if (method === "POST" && pathname === "/api/tags") {
      const { name } = await parseBody();
      if (!name || typeof name !== "string") return sendJson(400, { error: "name is required" });
      const stmt = db.prepare("INSERT INTO tags (name) VALUES (?)");
      const result = stmt.run(name);
      const id = Number(result.lastInsertRowid);
      sendJson(201, { id, name });
    }

    // DELETE /api/tags/:id
    const tagMatch = pathname.match(/^\/api\/tags\/(\d+)$/);
    if (method === "DELETE" && tagMatch) {
      const id = parseInt(tagMatch[1], 10);
      db.prepare("DELETE FROM note_tags WHERE tag_id = ?")
        .run(id);
      sendJson(200, { ok: true });
    }

    // Existing routes...
  } catch (err) {
    sendJson(500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

export default server;