import test from "node:test";
import assert from "node:assert/strict";
import { newCard, grade } from "../lib/srs.mjs";

test("newCard() creates a card with due ~now", () => {
  const c = newCard();
  assert.ok(c.due instanceof Date, "due should be a Date instance");
  const dueMs = c.due.getTime();
  const nowMs = Date.now();
  assert.ok(Math.abs(dueMs - nowMs) < 2000, `due should be ~now, got ${c.due}`);
});

test("grade Good advances due into the future", () => {
  const c = newCard();
  const { due, reps, state, rating } = grade(c, "Good");
  assert.strictEqual(rating, "Good", "rating should be Good");
  assert.strictEqual(reps, 1, "reps should be 1 after first grade");
  assert.strictEqual(state, 1, "state should advance to 1 (learning) after Good");
  const dueMs = new Date(due).getTime();
  const nowMs = Date.now();
  assert.ok(dueMs > nowMs, `Good should advance due into the future, got ${due}`);
});

test("grade Again moves due sooner than Good", () => {
  const goodCard = grade(newCard(), "Good");
  const againCard = grade(newCard(), "Again");

  const dueGoodMs = new Date(goodCard.due).getTime();
  const dueAgainMs = new Date(againCard.due).getTime();
  assert.ok(dueAgainMs <= dueGoodMs, "Again should move due earlier or equal to Good");
});

test("grade lossless JSON round-trip", () => {
  const c = newCard();
  const graded = grade(c, "Good");
  const json = JSON.stringify(graded);
  const parsed = JSON.parse(json);
  assert.strictEqual(parsed.rating, graded.rating, "rating should round-trip");
  assert.strictEqual(parsed.state, graded.state, "state should round-trip");
  assert.strictEqual(new Date(parsed.due).toISOString(), new Date(graded.due).toISOString(), "due should round-trip");
});