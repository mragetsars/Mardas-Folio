import assert from "node:assert/strict";
import test from "node:test";
import { draftHistory, draftHistoryShortcut } from "../../editor-src/draft-history.mjs";

test("draft history groups typing, isolates snapshots, and clears redo after a new edit", () => {
  const initial = { cells: [""] };
  const history = draftHistory(initial);
  const field = {};
  initial.cells[0] = "a";
  history.record(initial, field);
  initial.cells[0] = "ab";
  history.record(initial, field);
  history.endGroup();
  assert.deepEqual(history.step(), { cells: [""] });
  assert.deepEqual(history.step(true), { cells: ["ab"] });
  history.record({ cells: ["ab", "c"] });
  const restored = history.step();
  restored.cells.push("mutated");
  assert.deepEqual(history.step(true), { cells: ["ab", "c"] });
  assert.deepEqual(history.step(), { cells: ["ab"] });
  history.record({ cells: ["x"] });
  assert.equal(history.canRedo, false);
  assert.equal(history.step(true), null);
});

test("platform shortcuts and IME composition", () => {
  assert.equal(draftHistoryShortcut({ ctrlKey: true, key: "z" }), "undo");
  assert.equal(draftHistoryShortcut({ metaKey: true, shiftKey: true, key: "Z" }), "redo");
  assert.equal(draftHistoryShortcut({ ctrlKey: true, key: "y" }), "redo");
  assert.equal(draftHistoryShortcut({ ctrlKey: true, key: "z", isComposing: true }), null);
});
