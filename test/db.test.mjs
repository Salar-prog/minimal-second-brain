import test from "node:test";
import assert from "node:assert/strict";
import { open } from "../lib/db.mjs";

test("lib/db.mjs exports open", () => {
  assert.equal(typeof open, "function");
});
