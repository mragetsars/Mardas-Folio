import assert from "node:assert/strict";
import test from "node:test";
import {
  moveTab,
  nextTabAfterClose,
  normalizedTabOrder,
} from "../../frontend/js/features/documents/tab-order.mjs";

test("visual order keeps stable document IDs and picks a neighboring tab on close", () => {
  const order = normalizedTabOrder(["b", "b", "old", "a"], ["a", "b", "c"]);
  assert.deepEqual(order, ["b", "a", "c"]);
  assert.deepEqual(moveTab(order, "b", 2), ["a", "c", "b"]);
  assert.equal(moveTab(order, "old", 0), null);
  assert.equal(nextTabAfterClose(order, "a", new Set(["a"])), "c");
  assert.equal(nextTabAfterClose(order, "c", new Set(["c", "a"])), "b");
  assert.equal(nextTabAfterClose(order, "b", new Set(["a"])), "b");
  assert.equal(nextTabAfterClose(order, "a", new Set(order)), null);
});
