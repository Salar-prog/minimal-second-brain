import { DatabaseSync } from "node:sqlite";
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, text TEXT NOT NULL,
    created_at TEXT NOT NULL, embedding BLOB, embed_model TEXT,
    enriched INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS lenses(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS note_lenses(note_id INT, lens_id INT, suggested INT NOT NULL DEFAULT 0,
    PRIMARY KEY(note_id, lens_id));
  CREATE TABLE IF NOT EXISTS note_tags(note_id INT, tag_id INT, pinned INT NOT NULL DEFAULT 0,
    suggested INT NOT NULL DEFAULT 0, PRIMARY KEY(note_id, tag_id));
  CREATE TABLE IF NOT EXISTS links(a INT, b INT, score REAL NOT NULL, PRIMARY KEY(a, b));
  CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, note_id INT, q TEXT NOT NULL, a TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','retired')),
    srs BLOB, due TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS review_log(id INTEGER PRIMARY KEY, card_id INT,
    date TEXT NOT NULL, rating INT NOT NULL);
  CREATE TABLE IF NOT EXISTS daily_log(date TEXT PRIMARY KEY, note_quoted INT, batch TEXT NOT NULL, mode TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
export function open(dbPath) { const db = new DatabaseSync(dbPath); db.exec("PRAGMA journal_mode=WAL"); db.exec(SCHEMA); return db; }
export default { open };
export { SCHEMA };