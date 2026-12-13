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

  // Helper for JSON response
  function sendJson(status, data) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }

  // Helper to read JSON body
  async function parseBody() {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch (e) {
          reject(e);
        }
      });
      req.on("error", reject);
    });
  }

  try {
    // Routes matching
    // POST /api/notes
    if (method === "POST" && pathname === "/api/notes") {
      const data = await parseBody();
      if (!data || typeof data.text !== "string" || !data.text.trim()) {
        return sendJson(400, { error: "text is required" });
      }

      const now = new Date().toISOString();
      const stmt = db.prepare("INSERT INTO notes (text, created_at, enriched) VALUES (?, ?, 0)");
      const result = stmt.run(data.text, now);
      const id = Number(result.lastInsertRowid);

      const online = await ollama.isOnline();
      if (online) {
        db.prepare("UPDATE notes SET enriched = 1 WHERE id = ?").run(id);
      }

      return sendJson(201, { id, suggest: false });
    }

    // GET /api/notes/:id
    const noteMatch = pathname.match(/^\/api\/notes\/(\d+)$/);
    if (method === "GET" && noteMatch) {
      const id = parseInt(noteMatch[1], 10);
      const noteStmt = db.prepare("SELECT * FROM notes WHERE id = ?");
      const note = noteStmt.get(id);

      if (!note) {
        return sendJson(404, { error: "note not found" });
      }

      // tags
      const tagsStmt = db.prepare(`
        SELECT t.name, nt.pinned, nt.suggested 
        FROM tags t 
        JOIN note_tags nt ON t.id = nt.tag_id 
        WHERE nt.note_id = ?
      `);
      const tags = tagsStmt.all(id);

      // lenses
      const lensesStmt = db.prepare(`
        SELECT l.name, nl.suggested 
        FROM lenses l 
        JOIN note_lenses nl ON l.id = nl.lens_id 
        WHERE nl.note_id = ?
      `);
      const lenses = lensesStmt.all(id);

      // links (a or b matches id)
      const linksStmt = db.prepare(`
        SELECT a, b, score FROM links WHERE a = ? OR b = ?
      `);
      const links = linksStmt.all(id, id);

      // cards
      const cardsStmt = db.prepare(`
        SELECT id, note_id, q, a, status, due, created_at FROM cards WHERE note_id = ?
      `);
      const cards = cardsStmt.all(id);

      return sendJson(200, {
        text: note.text,
        tags: tags || [],
        lenses: lenses || [],
        links: links || [],
        cards: cards || []
      });
    }

    // PUT /api/notes/:id
    if (method === "PUT" && noteMatch) {
      const id = parseInt(noteMatch[1], 10);
      const data = await parseBody();
      if (!data || typeof data.text !== "string") {
        return sendJson(400, { error: "text is required" });
      }

      const noteStmt = db.prepare("SELECT id FROM notes WHERE id = ?");
      const note = noteStmt.get(id);
      if (!note) {
        return sendJson(404, { error: "note not found" });
      }

      db.prepare("UPDATE notes SET text = ? WHERE id = ?").run(data.text, id);
      return sendJson(200, { ok: true });
    }

    // DELETE /api/notes/:id
    if (method === "DELETE" && noteMatch) {
      const id = parseInt(noteMatch[1], 10);
      const noteStmt = db.prepare("SELECT id FROM notes WHERE id = ?");
      const note = noteStmt.get(id);
      if (!note) {
        return sendJson(404, { error: "note not found" });
      }

      db.prepare("DELETE FROM notes WHERE id = ?").run(id);
      db.prepare("DELETE FROM note_tags WHERE note_id = ?").run(id);
      db.prepare("DELETE FROM note_lenses WHERE note_id = ?").run(id);
      db.prepare("DELETE FROM links WHERE a = ? OR b = ?").run(id, id);
      db.prepare("DELETE FROM cards WHERE note_id = ?").run(id);

      return sendJson(200, { ok: true });
    }

    // Task 7: Confirm
    if (method === "POST" && pathname.match(/^\/api\/notes\/\d+\/confirm$/)) {
      const id = parseInt(pathname.split("/")[3], 10);
      return handleConfirm(req, res, id, db, parseBody, sendJson);
    }

    // Task 7: Card
    if (method === "POST" && pathname.match(/^\/api\/notes\/\d+\/card$/)) {
      const id = parseInt(pathname.split("/")[3], 10);
      return handleCreateCard(req, res, id, db, sendJson);
    }

    // GET /api/search
    if (method === "GET" && pathname === "/api/search") {
      const q = url.searchParams.get("q");
      if (!q) return sendJson(200, { mode: "keyword", results: [] });
      const online = await ollama.isOnline();
      if (!online) {
        // keyword search
        const qWords = q.toLowerCase().split(/[^a-z0-9]+/g).filter(w => w);
        const notesStmt = db.prepare("SELECT id, text FROM notes");
        const notes = notesStmt.all();
        const results = notes.map(note => {
          const noteWords = note.text.toLowerCase().split(/[^a-z0-9]+/g).filter(w => w);
          const matches = qWords.filter(qw => noteWords.includes(qw)).length;
          const score = noteWords.length ? matches / noteWords.length : 0;
          return { id: note.id, text: note.text, score };
        }).sort((a, b) => b.score - a.score).slice(0, 10);
        return sendJson(200, { mode: "keyword", results });
      } else {
        // semantic search
        const models = await ollama.listModels();
        const model = models.length ? models[0] : "all-minilm:22m";
        const embedRes = await ollama.embed(model, [q]);
        if (!embedRes?.embedding) return sendJson(200, { mode: "semantic", results: [] });
        const queryEmbedding = new Float32Array(embedRes.embedding);
        const notesStmt = db.prepare("SELECT id, text, embedding FROM notes WHERE embedding IS NOT NULL");
        const notes = notesStmt.all();
        const results = notes.map(note => {
          try {
            const noteEmbedding = new Float32Array(note.embedding);
            const score = dbLib.cosine(queryEmbedding, noteEmbedding);
            return { id: note.id, text: note.text, score };
          } catch (e) {
            return { id: note.id, text: note.text, score: 0 };
          }
        }).sort((a, b) => b.score - a.score).slice(0, 10);
        const roundedResults = results.map(r => ({ ...r, score: Math.round(r.score * 10000) / 10000 }));
        return sendJson(200, { mode: "semantic", results: roundedResults });
      }
    }
    return sendJson(404, { error: "not found" });
  } catch (err) {
    return sendJson(500, { error: err.message });
  }
});

// Implementation for Task 7
function handleConfirm(req, res, id, db, parseBody, sendJson) {
  return parseBody().then(data => {
    const { lenses = [], tags = [], pinned = [] } = data;
    
    const note = db.prepare("SELECT id FROM notes WHERE id = ?").get(id);
    if (!note) return sendJson(404, { error: "note not found" });

    db.exec("BEGIN TRANSACTION");
    try {
      // Lenses
      for (const name of lenses) {
        db.prepare("INSERT OR IGNORE INTO lenses (name) VALUES (?)").run(name);
        const lensId = db.prepare("SELECT id FROM lenses WHERE name = ?").get(name).id;
        db.prepare(`
          INSERT INTO note_lenses (note_id, lens_id, suggested) VALUES (?, ?, 0)
          ON CONFLICT(note_id, lens_id) DO UPDATE SET suggested = 0
        `).run(id, lensId);
      }

      // Tags
      for (const name of tags) {
        db.prepare("INSERT OR IGNORE INTO tags (name) VALUES (?)").run(name);
        const tagId = db.prepare("SELECT id FROM tags WHERE name = ?").get(name).id;
        const isPinned = pinned.includes(tagId) ? 1 : 0;
        db.prepare(`
          INSERT INTO note_tags (note_id, tag_id, suggested, pinned) VALUES (?, ?, 0, ?)
          ON CONFLICT(note_id, tag_id) DO UPDATE SET suggested = 0, pinned = ?
        `).run(id, tagId, isPinned, isPinned);
      }

      // Draft card (idempotent)
      const existingDraft = db.prepare("SELECT id FROM cards WHERE note_id = ? AND status = 'draft' AND q = 'draft' AND a = 'draft'").get(id);
      if (!existingDraft) {
        db.prepare("INSERT INTO cards (note_id, q, a, status, created_at) VALUES (?, 'draft', 'draft', 'draft', ?)")
          .run(id, new Date().toISOString());
      }

      db.exec("COMMIT");
      sendJson(200, { ok: true });
    } catch (e) {
      db.exec("ROLLBACK");
      sendJson(500, { error: e.message });
    }
  });
}

function handleCreateCard(req, res, id, db, sendJson) {
  const note = db.prepare("SELECT id FROM notes WHERE id = ?").get(id);
  if (!note) return sendJson(404, { error: "note not found" });

  const result = db.prepare("INSERT INTO cards (note_id, q, a, status, created_at) VALUES (?, 'draft', 'draft', 'draft', ?)")
    .run(id, new Date().toISOString());
  
  sendJson(201, { id: Number(result.lastInsertRowid) });
}

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

export default server;
