import test from "node:test";
import assert from "node:assert/strict";
import { toolbarOrder, updateOrder } from "../../frontend/js/features/workspace/editor-toolbar.mjs";

test("unsupported commands are ignored and new tools keep their default order", () => {
  assert.deepEqual(
    toolbarOrder(["insert", "heading", "bold", "table"], ["table", "missing", "insert", "table"]),
    ["table", "insert", "heading", "bold"],
  );
});

test("reordering shared buttons retains preferences for tools in other documents", () => {
  const old = ["insert", "wrap", "bold", "save", "find"];
  const next = updateOrder(old, ["find", "view", "save"]);
  assert.deepEqual(toolbarOrder(["view", "save", "find"], next), ["find", "view", "save"]);
  assert.deepEqual(toolbarOrder(["insert", "bold", "wrap"], next), ["insert", "wrap", "bold"]);
  assert.deepEqual(updateOrder(next, ["find", "view", "save"]), next);
});
