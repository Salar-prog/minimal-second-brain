import http from "node:http";
import fs from "node:fs";
import dbLib, { cosine } from "./lib/db.mjs";
import ollama from "./lib/ollama.mjs";
import { newCard, grade } from "./lib/srs.mjs";
import { keywordSearch, seededPick, verbatimQuote } from "./lib/offline.mjs";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const DB_PATH = process.env.DB_PATH || "./brain.db";

const db = dbLib.open(DB_PATH);

// Embed model is settings-driven (default nomic-embed-text); changing it re-queues all notes (spec §4).
const getEmbedModel = () =>
  db.prepare("SELECT value FROM settings WHERE key = 'embed_model'").get()?.value || "nomic-embed-text";
const getChatModel = () =>
  db.prepare("SELECT value FROM settings WHERE key = 'chat_model'").get()?.value || "qwen2.5:1.5b";

// Enrich one note: embed + top-4 semantic links (score >= 0.35) persisted to links (spec §5.1/§5.2).
// Offline -> { enriched: 0 }; the backfill loop below picks it up when Ollama returns.
const enriching = new Set();
async function enrichNote(noteId) {
  if (enriching.has(noteId)) return { enriched: 0 };
  enriching.add(noteId);
  try {
    const note = db.prepare("SELECT id, text FROM notes WHERE id = ?").get(noteId);
    if (!note) return { enriched: 0 };
    if (!(await ollama.isOnline())) return { enriched: 0 };
    const model = getEmbedModel();
    const data = await ollama.embed(model, note.text);
    if (!data?.embedding) return { enriched: 0 };
    const vec = Float32Array.from(data.embedding);
    const top = db.prepare("SELECT id, embedding FROM notes WHERE id != ?").all(noteId)
      .filter((r) => r.embedding)
      .map((r) => ({ id: r.id, score: cosine(vec, new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4)) }))
      .filter((l) => l.score >= 0.35)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    db.prepare("UPDATE notes SET embedding = ?, embed_model = ?, enriched = 1 WHERE id = ?")
      .run(Buffer.from(vec.buffer), model, noteId);
    for (const l of top) {
      const [a, b] = l.id < noteId ? [l.id, noteId] : [noteId, l.id];
      db.prepare("INSERT INTO links(a, b, score) VALUES (?, ?, ?) ON CONFLICT(a, b) DO UPDATE SET score = MAX(score, excluded.score)").run(a, b, l.score);
    }
    return { enriched: 1, topLinks: top };
  } finally {
    enriching.delete(noteId);
  }
}

// Backfill queue: enrich notes that are un-enriched or stale under a different embed model (spec §4/§5.1).
// Runs at boot + every 15s; opportunistic, never blocks requests.
function runBackfill() {
  (async () => {
    try {
      if (!(await ollama.isOnline())) return;
      const rows = db.prepare(
        "SELECT id FROM notes WHERE enriched = 0 OR COALESCE(embed_model, '') != ? ORDER BY id LIMIT 5"
      ).all(getEmbedModel());
      for (const row of rows) await enrichNote(row.id);
    } catch {}
  })();
}
runBackfill();
setInterval(runBackfill, 15000);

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
    // POST /api/notes
    if (method === "POST" && pathname === "/api/notes") {
      const { text } = await parseBody();
      if (!text || typeof text !== "string") return sendJson(400, { error: "text is required" });
      const stmt = db.prepare("INSERT INTO notes(text, created_at, enriched) VALUES(?, ?, 0)");
      stmt.run(text, new Date().toISOString());
      const result = db.prepare("SELECT last_insert_rowid() as id").get();
      enrichNote(result.id).catch(() => {}); // fire-and-forget; backfill loop covers offline/failures
      return sendJson(201, { id: result.id, suggest: false });
    }

    // GET /api/notes/:id
    {
      const m = pathname.match(/^\/api\/notes\/(\d+)$/);
      if (method === "GET" && m) {
        const noteId = parseInt(m[1], 10);
        const note = db.prepare("SELECT id, text, created_at, enriched, embed_model FROM notes WHERE id = ?").get(noteId);
        if (!note) return sendJson(404, { error: "note not found" });
        const cards = db.prepare("SELECT * FROM cards WHERE note_id = ?").all(noteId);
        const logStmt = db.prepare("SELECT rating, date FROM review_log WHERE card_id = ?");
        const cardsOut = cards.map(c => ({ ...c, review_log: logStmt.all(c.id) }));
        return sendJson(200, { text: note.text, tags: [], lenses: [], links: [], cards: cardsOut, enriched: note.enriched, embed_model: note.embed_model });
      }
      // PUT /api/notes/:id
      if (method === "PUT" && m) {
        const noteId = parseInt(m[1], 10);
        const { text } = await parseBody();
        if (!text || typeof text !== "string") return sendJson(400, { error: "text is required" });
        // text changed -> stale embedding; backfill loop re-enriches when online
        db.prepare("UPDATE notes SET text = ?, embedding = NULL, enriched = 0 WHERE id = ?").run(text, noteId);
        return sendJson(200, { text });
      }
      // DELETE /api/notes/:id
      if (method === "DELETE" && m) {
        const noteId = parseInt(m[1], 10);
        db.prepare("DELETE FROM notes WHERE id = ?").run(noteId);
        return sendJson(200, { ok: true });
      }
    }

    // POST /api/notes/:id/card
    {
      const m = pathname.match(/^\/api\/notes\/(\d+)\/card$/);
      if (method === "POST" && m) {
        const noteId = parseInt(m[1], 10);
        const body = await parseBody();
        const q = body.q || "?";
        const a = body.a || "?";
        const now = new Date().toISOString();
        db.prepare("INSERT INTO cards(note_id, q, a, status, created_at) VALUES(?, ?, ?, 'draft', ?)").run(noteId, q, a, now);
        const result = db.prepare("SELECT * FROM cards WHERE note_id = ? ORDER BY id DESC LIMIT 1").get(noteId);
        return sendJson(201, { id: result.id, q: result.q, a: result.a, status: result.status, created_at: result.created_at });
      }
    }

    // POST /api/notes/:id/enrich — explicit trigger; the backfill loop covers the rest
    {
      const m = pathname.match(/^\/api\/notes\/(\d+)\/enrich$/);
      if (method === "POST" && m) {
        const out = await enrichNote(parseInt(m[1], 10));
        return sendJson(200, out);
      }
    }

    // POST /api/notes/:id/confirm
    {
      const m = pathname.match(/^\/api\/notes\/(\d+)\/confirm$/);
      if (method === "POST" && m) {
        const noteId = parseInt(m[1], 10);
        const body = await parseBody();
        const { lenses = [], tags = [], pinned = [] } = body;

        db.exec("BEGIN TRANSACTION");
        try {
          for (const lensName of lenses) {
            let lensRow = db.prepare("SELECT id FROM lenses WHERE name = ?").get(lensName);
            let lensId;
            if (lensRow) { lensId = lensRow.id; }
            else {
              const r = db.prepare("INSERT INTO lenses (name) VALUES (?)").run(lensName);
              lensId = Number(r.lastInsertRowid);
              lensRow = { id: lensId };
            }
            db.prepare("INSERT OR IGNORE INTO note_lenses (note_id, lens_id, suggested) VALUES (?, ?, 0)").run(noteId, lensId);
          }
          for (const tagName of tags) {
            let tagRow = db.prepare("SELECT id FROM tags WHERE name = ?").get(tagName);
            let tagId;
            if (tagRow) { tagId = tagRow.id; }
            else {
              const r = db.prepare("INSERT INTO tags (name) VALUES (?)").run(tagName);
              tagId = Number(r.lastInsertRowid);
              tagRow = { id: tagId };
            }
            db.prepare("INSERT OR IGNORE INTO note_tags (note_id, tag_id, suggested) VALUES (?, ?, 0)").run(noteId, tagId);
          }
          for (const pinnedId of pinned) {
            const tagRow = db.prepare("SELECT id FROM tags WHERE id = ?").get(pinnedId);
            if (tagRow) db.prepare("UPDATE note_tags SET pinned = 1 WHERE note_id = ? AND tag_id = ?").run(noteId, tagRow.id);
          }
          db.prepare("INSERT INTO cards(note_id, q, a, status, created_at) VALUES(?, ?, ?, 'draft', ?)").run(noteId, "?", "?", new Date().toISOString());
          db.exec("COMMIT");
          return sendJson(200, { ok: true });
        } catch (e) {
          db.exec("ROLLBACK");
          return sendJson(500, { error: e.message });
        }
      }
    }

    // POST /api/lenses
    if (method === "POST" && pathname === "/api/lenses") {
      const { name } = await parseBody();
      if (!name || typeof name !== "string") return sendJson(400, { error: "name is required" });
      const result = db.prepare("INSERT INTO lenses (name) VALUES (?)").run(name);
      const id = Number(result.lastInsertRowid);
      return sendJson(201, { id, name });
    }

    // PUT /api/lenses/:id
    {
      const m = pathname.match(/^\/api\/lenses\/(\d+)$/);
      if (method === "PUT" && m) {
        const id = parseInt(m[1], 10);
        const { name } = await parseBody();
        if (typeof name !== "string") return sendJson(400, { error: "name is required" });
        const result = db.prepare("UPDATE lenses SET name = ? WHERE id = ?").run(name, id);
        if (result.changes === 0) return sendJson(404, { error: "lens not found" });
        return sendJson(200, { id, name });
      }
      // DELETE /api/lenses/:id
      if (method === "DELETE" && m) {
        const id = parseInt(m[1], 10);
        db.prepare("DELETE FROM note_lenses WHERE lens_id = ?").run(id);
        db.prepare("DELETE FROM lenses WHERE id = ?").run(id);
        return sendJson(200, { ok: true });
      }
    }

    // POST /api/lenses/:id/merge
    {
      const m = pathname.match(/^\/api\/lenses\/(\d+)\/merge$/);
      if (method === "POST" && m) {
        const id = parseInt(m[1], 10);
        const { into: targetId } = await parseBody();
        if (!targetId) return sendJson(400, { error: "targetId is required" });

        db.exec("BEGIN TRANSACTION");
        try {
          db.prepare("DELETE FROM note_lenses WHERE lens_id = ? AND note_id IN (SELECT note_id FROM note_lenses WHERE lens_id = ?)").run(targetId, id);
          db.prepare("UPDATE note_lenses SET lens_id = ? WHERE lens_id = ?").run(targetId, id);
          db.prepare("DELETE FROM lenses WHERE id = ?").run(id);
          db.exec("COMMIT");
          return sendJson(200, { ok: true });
        } catch (e) {
          db.exec("ROLLBACK");
          return sendJson(500, { error: e.message });
        }
      }
    }

    // POST /api/tags
    if (method === "POST" && pathname === "/api/tags") {
      const { name } = await parseBody();
      if (!name || typeof name !== "string") return sendJson(400, { error: "name is required" });
      const result = db.prepare("INSERT INTO tags (name) VALUES (?)").run(name);
      const id = Number(result.lastInsertRowid);
      return sendJson(201, { id, name });
    }

    // DELETE /api/tags/:id
    {
      const m = pathname.match(/^\/api\/tags\/(\d+)$/);
      if (method === "DELETE" && m) {
        const id = parseInt(m[1], 10);
        db.prepare("DELETE FROM note_tags WHERE tag_id = ?").run(id);
        db.prepare("DELETE FROM tags WHERE id = ?").run(id);
        return sendJson(200, { ok: true });
      }
    }

    // POST /api/cards/:id/promote
    {
      const m = pathname.match(/^\/api\/cards\/(\d+)\/promote$/);
      if (method === "POST" && m) {
        const cardId = parseInt(m[1], 10);
        const card = db.prepare("SELECT note_id, status FROM cards WHERE id = ?").get(cardId);
        if (!card) return sendJson(404, { error: "card not found" });
        if (card.status !== "draft") return sendJson(400, { error: "card must be draft" });

        const srsState = JSON.stringify(newCard());
        const now = new Date().toISOString();
        db.prepare("UPDATE cards SET status = ?, srs = ?, due = ?, created_at = ? WHERE id = ?").run("active", srsState, now, now, cardId);
        return sendJson(200, db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId));
      }
    }

    // POST /api/cards/:id/grade
    {
      const m = pathname.match(/^\/api\/cards\/(\d+)\/grade$/);
      if (method === "POST" && m) {
        const cardId = parseInt(m[1], 10);
        const body = await parseBody();
        const rating = body.rating;
        if (rating === undefined) return sendJson(400, { error: "rating is required" });

        const card = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId);
        if (!card) return sendJson(404, { error: "card not found" });
        if (card.status !== "active") return sendJson(400, { error: "card must be active" });

        const srsState = card.srs ? JSON.parse(card.srs) : newCard();
        const graded = grade(srsState, rating);
        db.prepare("UPDATE cards SET srs = ?, due = ? WHERE id = ?").run(JSON.stringify(graded), graded.due.toISOString(), cardId);
        db.prepare("INSERT INTO review_log (card_id, date, rating) VALUES (?, ?, ?)").run(cardId, new Date().toISOString().slice(0, 10), rating);
        return sendJson(200, graded);
      }
    }

    // GET /api/cards
    if (method === "GET" && pathname === "/api/cards") {
      const deck = url.searchParams.get("deck");
      let cards;
      if (deck === "all") {
        cards = db.prepare("SELECT * FROM cards WHERE status = 'active'").all();
      } else if (deck && deck.startsWith("lens:")) {
        const lensId = parseInt(deck.split(":")[1], 10);
        cards = db.prepare(
          "SELECT c.* FROM cards c JOIN notes n ON c.note_id = n.id JOIN note_lenses nl ON n.id = nl.note_id WHERE c.status = 'active' AND nl.lens_id = ?"
        ).all(lensId);
      } else if (deck === "drafts") {
        cards = db.prepare("SELECT * FROM cards WHERE status = 'draft'").all();
      } else {
        return sendJson(400, { error: "invalid deck param" });
      }
      return sendJson(200, cards);
    }

    // GET / — single-file UI (spec §8)
    if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(new URL("./index.html", import.meta.url)));
    }

    // GET /api/search — semantic when Ollama online, keyword fallback otherwise (spec §5.1)
    if (method === "GET" && pathname === "/api/search") {
      const q = url.searchParams.get("q");
      if (!q) return sendJson(400, { error: "q is required" });
      const online = await ollama.isOnline();
      const embData = online ? await ollama.embed(getEmbedModel(), q) : null;
      if (embData?.embedding) {
        const queryVector = new Float32Array(embData.embedding);
        const rows = db.prepare("SELECT id, text, embedding FROM notes WHERE embedding IS NOT NULL").all();
        const results = rows
          .map((row) => ({
            id: row.id,
            text: row.text,
            score: cosine(queryVector, new Float32Array(row.embedding.buffer, row.embedding.byteOffset, row.embedding.byteLength / 4)),
          }))
          .filter((r) => r.score >= 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 10);
        return sendJson(200, { mode: "semantic", results });
      }
      const notes = db.prepare("SELECT id, text FROM notes").all();
      return sendJson(200, { mode: "keyword", results: keywordSearch(notes, q) });
    }

    // GET /api/graph — nodes + deterministic lens/pinned-tag edges, links-table overlay (spec §4/§5.2)
    if (method === "GET" && pathname === "/api/graph") {
      // primary lens = lowest lens.id per note (no primary flag in schema; deterministic)
      const nodes = db.prepare(`
        SELECT n.id,
          (SELECT l.name FROM note_lenses nl JOIN lenses l ON l.id = nl.lens_id
             WHERE nl.note_id = n.id ORDER BY l.id LIMIT 1) AS lens,
          (SELECT COUNT(*) FROM note_tags WHERE note_id = n.id) AS tagCount
        FROM notes n ORDER BY n.id`).all();
      const pinned = new Map();
      for (const r of db.prepare("SELECT note_id, tag_id FROM note_tags WHERE pinned = 1").all()) {
        if (!pinned.has(r.note_id)) pinned.set(r.note_id, new Set());
        pinned.get(r.note_id).add(r.tag_id);
      }
      const linkByPair = new Map();
      for (const r of db.prepare("SELECT a, b, score FROM links").all()) {
        const k = (r.a < r.b ? r.a : r.b) + ":" + (r.a < r.b ? r.b : r.a);
        linkByPair.set(k, Math.max(linkByPair.get(k) || 0, r.score));
      }
      const edges = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const A = nodes[i], B = nodes[j];
          const sharedPinned = [...(pinned.get(A.id) || [])].some((t) => (pinned.get(B.id) || new Set()).has(t));
          const shared = (A.lens && A.lens === B.lens ? 1 : 0) + (sharedPinned ? 1 : 0);
          const det = shared ? Math.min(0.5 + 0.1 * shared, 0.9) : 0;
          const score = Math.round(Math.max(det, linkByPair.get(A.id + ":" + B.id) || 0) * 1000) / 1000;
          if (score > 0) edges.push({ a: A.id, b: B.id, score });
        }
      }
      return sendJson(200, { nodes, edges });
    }

    // GET /api/today — daily ritual: quote, seeded due-batch, streak (spec §5.3)
    if (method === "GET" && pathname === "/api/today") {
      const today = new Date().toISOString().slice(0, 10);
      const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

      // Quote: deterministic note of the day; online the chat model weaves it into one fresh line,
      // otherwise it stays verbatim (spec §5.3). One source is within the spec's 1–3 range.
      const notes = db.prepare("SELECT id, text FROM notes").all();
      const picked = verbatimQuote(notes, today);
      let quote = null;
      if (picked) {
        const sources = [{ id: picked.id, text: picked.text }];
        let woven = null;
        if (await ollama.isOnline()) {
          const c = await ollama.chat(getChatModel(), "Weave this note into one fresh line of plain text, no preamble, no quotes: " + picked.text);
          woven = c?.message?.content?.trim() || null;
        }
        quote = woven
          ? { text: woven, mode: "woven", sources }
          : { text: picked.text, mode: "verbatim", sources };
      }

      // Batch: most-overdue active cards first, seeded fill among the rest (stable per date).
      const row = db.prepare("SELECT value FROM settings WHERE key = 'batch_size'").get();
      const batchSize = parseInt(row?.value ?? "5", 10);
      const active = db.prepare("SELECT id, due FROM cards WHERE status = 'active' ORDER BY due ASC, id ASC").all();
      const dueToday = active.filter((c) => c.due && c.due.slice(0, 10) <= today).map((c) => c.id);
      const rest = active.filter((c) => !(c.due && c.due.slice(0, 10) <= today)).map((c) => c.id);
      const batch = dueToday.slice(0, batchSize);
      if (batch.length < batchSize) batch.push(...seededPick(today, batchSize - batch.length, rest));

      // Streak: consecutive days ending today with any review_log or daily_log row.
      const activeDays = new Set(
        db.prepare("SELECT DISTINCT date FROM review_log").all()
          .concat(db.prepare("SELECT DISTINCT date FROM daily_log").all())
          .map((r) => r.date)
      );
      let streak = 0;
      if (activeDays.has(today)) {
        streak = 1;
        for (let i = 1; activeDays.has(daysAgo(i)); i++) streak++;
      }

      // Record today's ritual (only when there is content, so an empty brain stays streak 0).
      if (quote || batch.length) {
        db.prepare("INSERT OR REPLACE INTO daily_log (date, note_quoted, batch, mode) VALUES (?, ?, ?, ?)")
          .run(today, picked ? picked.id : null, JSON.stringify(batch), quote ? quote.mode : null);
      }

      return sendJson(200, { quote, batch, streak });
    }

    // GET /api/settings — defaults if not set; batchSize shares the batch_size key /api/today reads (spec §4)
    if (method === "GET" && pathname === "/api/settings") {
      const val = (k) => db.prepare("SELECT value FROM settings WHERE key = ?").get(k)?.value;
      return sendJson(200, {
        embedModel: val("embed_model") ?? "nomic-embed-text",
        chatModel: val("chat_model") ?? "qwen2.5:1.5b",
        batchSize: parseInt(val("batch_size") ?? "5", 10),
      });
    }

    // PUT /api/settings — persist; changing embedModel queues re-embed of all notes (spec §4)
    if (method === "PUT" && pathname === "/api/settings") {
      const body = await parseBody();
      const set = (k, v) => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(k, String(v));
      if (body.embedModel !== undefined && body.embedModel !== getEmbedModel()) {
        set("embed_model", body.embedModel);
        // stale under the new model; boot-time + periodic backfill re-enriches (never blocks)
        db.prepare("UPDATE notes SET embedding = NULL, embed_model = NULL, enriched = 0").run();
      } else if (body.embedModel !== undefined) set("embed_model", body.embedModel);
      if (body.chatModel !== undefined) set("chat_model", body.chatModel);
      if (body.batchSize !== undefined) set("batch_size", body.batchSize);
      return sendJson(200, { ok: true });
    }

    // GET /api/ollama — status + model picker data (spec §4);
    // embedReady/chatReady tell the UI which pull is missing when Ollama is up but the graph is empty
    if (method === "GET" && pathname === "/api/ollama") {
      const online = await ollama.isOnline();
      const models = (online ? (await ollama.listModels()).map((m) => m.name) : []);
      const embedModel = getEmbedModel();
      const chatModel = getChatModel();
      // Ollama's /api/tags reports tagged names ("nomic-embed-text:latest") while settings
      // store the bare name — compare on base so a freshly pulled model reads as ready
      const has = (m) => models.includes(m) || models.some((n) => n.split(":")[0] === m);
      return sendJson(200, {
        online, models,
        embedModel, embedReady: online && has(embedModel),
        chatModel, chatReady: online && has(chatModel),
      });
    }

    // Catch-all
    return sendJson(404, { error: "not found" });
  } catch (err) {
    try { res.writeHead(500, { "Content-Type": "application/json" }); } catch {}
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

export default server;
