import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { open, SCHEMA } from "../lib/db.mjs";

test("lib/db.mjs exports open", () => {
  assert.equal(typeof open, "function");
});

test("open returns DatabaseSync instance", () => {
  const db = open(":memory:");
  assert.ok(db instanceof DatabaseSync);
});

test("migrate creates all tables in §3 schema", () => {
  const db = open(":memory:");
  // Use prepare + all since db.exec returns undefined in Node 24
  const getTable = (name) => {
    const stmt = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`);
    const rows = stmt.all();
    return rows.length > 0;
  };
  const tables = ["notes", "lenses", "tags", "note_lenses", "note_tags", "links", "cards", "review_log", "daily_log", "settings"];
  for (const t of tables) {
    assert.ok(getTable(t), `Table ${t} should exist`);
  }
});

test("insert + select round-trip on notes", () => {
  const db = open(":memory:");
  const now = new Date().toISOString();
  const stmt = db.prepare(`INSERT INTO notes(text, created_at) VALUES('hello world', '${now}')`);
  stmt.run();
  stmt.free = () => {}; // no-op since stmt.free not in Node 24
  // Read back with get
  const getStmt = db.prepare(`SELECT text, created_at FROM notes WHERE text='hello world'`);
  const row = getStmt.get();
  assert.equal(row.text, "hello world");
  assert.equal(row.created_at, now);
});

test("re-running migrate is idempotent", () => {
  const db = open(":memory:");
  assert.doesNotThrow(() => db.exec(SCHEMA));
  // After schema re-run, tables exist (empty). Verify by counting notes.
  const stmt = db.prepare("SELECT count(*) FROM notes");
  const row = stmt.get();
  assert.equal(row["count(*)"], 0, "notes table should be empty after re-migrate");
});