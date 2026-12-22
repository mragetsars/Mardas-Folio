import assert from "node:assert/strict";
import test from "node:test";

import { createWorkspaceLibraryMembership } from "../../frontend/js/features/library/workspace-membership.mjs";

test("rebinding Library membership keeps one listener per action and the trigger's focus", async () => {
  const button = new EventTarget();
  const edit = new EventTarget();
  const remove = new EventTarget();
  const focus = [];
  button.focus = () => focus.push(button);
  const summary = { focus: () => focus.push(summary) };
  const controls = new Map([
    ["summary", summary],
    ["#workspace-library-manage", edit],
    ["#workspace-library-remove", remove],
  ]);
  const menu = { open: true, querySelector: (selector) => controls.get(selector) };
  const model = { id: "open-file" };
  const managed = [];
  const removed = [];
  const messages = [];
  const membership = createWorkspaceLibraryMembership({
    button,
    menu,
    activeDocument: () => model,
    manage(document, { restore }) {
      managed.push(document);
      restore();
    },
    remove: async (document) => {
      removed.push(document);
      return true;
    },
    onChange: (message) => messages.push(message),
  });

  membership.bind();
  membership.bind();
  button.dispatchEvent(new Event("click"));
  membership.open();
  edit.dispatchEvent(new Event("click"));
  remove.dispatchEvent(new Event("click"));
  await Promise.resolve();

  assert.deepEqual(managed, [model, model, model]);
  assert.deepEqual(removed, [model]);
  assert.deepEqual(messages, ["shelfRemoved"]);
  assert.deepEqual(focus, [button, button, summary, summary]);
  assert.equal(menu.open, false);
});
