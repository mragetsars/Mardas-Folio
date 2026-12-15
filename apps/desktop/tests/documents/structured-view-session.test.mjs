import assert from "node:assert/strict";
import { test } from "node:test";
import { createStructuredViewSession } from "../../frontend/js/features/documents/structured-view-session.mjs";

test("switching documents deactivates the old surface even when both use the same editor", () => {
  const calls = [];
  const session = createStructuredViewSession({ onLeave: () => calls.push("clear") });
  const sheetView = {
    render: (model) => calls.push(model.id),
    deactivate: () => calls.push("deactivate"),
    commitPendingDrafts: () => false,
  };
  const first = { id: "first" };
  session.mount(sheetView, first, "fa");
  session.mount(sheetView, first, "en");
  assert.equal(session.commitPendingDrafts(), false);
  session.mount(sheetView, { id: "second" }, "en");
  session.unmount();
  assert.deepEqual(calls, [
    "clear",
    "first",
    "first",
    "clear",
    "deactivate",
    "second",
    "clear",
    "deactivate",
  ]);
  assert.equal(session.commitPendingDrafts(), true);
});
