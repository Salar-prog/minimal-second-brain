import test from "node:test";
import assert from "node:assert/strict";
import { contentWords, keywordSearch, seededPick, verbatimQuote } from "../lib/offline.mjs";

test("contentWords strips stopwords and dedupes", () => {
  assert.deepEqual(contentWords("the hello world the hello"), ["hello", "world"]);
  assert.deepEqual(contentWords("  A  "), []);
});

test("keywordSearch ranks overlap above no-overlap, deterministically", () => {
  const notes = [
    { id: 1, text: "hello world of ideas" },
    { id: 2, text: "goodbye moon" },
    { id: 3, text: "hello again" },
  ];
  const out = keywordSearch(notes, "hello world");
  assert.ok(out.length >= 1);
  // note 1 contains both words -> top; note 2 contains neither -> excluded
  assert.strictEqual(out[0].id, 1);
  assert.ok(!out.some((n) => n.id === 2));
  // deterministic order on repeated call
  const out2 = keywordSearch(notes, "hello world");
  assert.deepEqual(out.map((n) => n.id), out2.map((n) => n.id));
});

test("seededPick is stable per seed and distinct", () => {
  const items = [10, 20, 30, 40, 50];
  const a = seededPick("2026-12-14", 2, items);
  const b = seededPick("2026-12-14", 2, items);
  assert.deepEqual(a, b);
  assert.strictEqual(a.length, 2);
  assert.notDeepStrictEqual(new Set(a), new Set([a[0], a[0]])); // two distinct values
  assert.notStrictEqual(a[0], a[1]);
});

test("verbatimQuote is deterministic by date", () => {
  const notes = [
    { id: 1, text: "alpha" },
    { id: 2, text: "beta" },
    { id: 3, text: "gamma" },
  ];
  assert.strictEqual(verbatimQuote(notes, "2026-12-14").id, verbatimQuote(notes, "2026-12-14").id);
  // different dates may or may not differ, but same date must not
  const x = verbatimQuote(notes, "2026-12-14");
  assert.ok(notes.some((n) => n.id === x.id));
});
