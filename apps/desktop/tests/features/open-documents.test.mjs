import test from "node:test";
import assert from "node:assert/strict";
import { createOpenDocuments } from "../../frontend/js/features/documents/open-documents.mjs";

test("one owner updates tab membership, display order and selection on close", () => {
  const tabs = createOpenDocuments();
  const first = { id: "first", path: "C:/Books/one.md", content: "پیش‌نویس" };
  const middle = { id: "middle", path: "C:/Books/two.md" };
  const last = { id: "last", path: "C:/Books/three.md" };
  tabs.add(first, middle, last);
  assert.equal(tabs.findByPath("c:/books/ONE.md"), first);
  assert.throws(() => tabs.list().pop(), TypeError);
  tabs.move(last.id, 0);
  tabs.select(middle.id);

  const pending = tabs.captureActivation();
  assert.deepEqual(tabs.close(new Set([last.id, middle.id])), {
    previous: middle.id,
    activeId: first.id,
  });
  assert.equal(pending(), false);
  assert.deepEqual(tabs.list(), [first]);
  assert.deepEqual(tabs.orderedTabs(), [first]);
  assert.equal(tabs.findById(last.id), null);
  assert.equal(tabs.contains(middle), false);
  assert.equal(tabs.activeDocument(), first);
  assert.equal(first.content, "پیش‌نویس");
});

test("removing the return tab while the New Tab page is open cannot restore a closed document", () => {
  const tabs = createOpenDocuments();
  const first = { id: "first", path: "/docs/first.md" };
  const second = { id: "second", path: "/docs/second.md" };
  tabs.add(first, second);
  tabs.select(first.id);
  tabs.openNewTab();
  assert.equal(tabs.persist(null, null).activePath, first.path);

  tabs.close(new Set([first.id]));
  assert.equal(tabs.activeDocument(), null);
  assert.deepEqual(tabs.persist("/docs", null), {
    paths: [second.path],
    activePath: null,
    projectPath: "/docs",
  });
  assert.equal(tabs.returnFromNewTab, second);
  assert.deepEqual(tabs.orderedTabs(), [second]);
});
