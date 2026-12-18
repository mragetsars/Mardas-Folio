import test from "node:test";
import assert from "node:assert/strict";
import { createHeaderPopovers } from "../../frontend/js/features/workspace/header-popovers.mjs";

test("rebinding header popovers leaves one handler for each click and keyboard action", () => {
  const elements = new Map();
  const root = new EventTarget();
  root.getElementById = (id) => {
    if (!elements.has(id)) {
      const element = new EventTarget();
      element.ownerDocument = root;
      element.classList = new Set(["hidden"]);
      element.classList.remove = (name) => element.classList.delete(name);
      element.getClientRects = () => [];
      element.querySelectorAll = () => [];
      element.querySelector = () => null;
      element.setAttribute = (name, value) => (element[name] = value);
      elements.set(id, element);
    }
    return elements.get(id);
  };
  let opens = 0;
  const popovers = createHeaderPopovers({
    root,
    beforeOpen: () => opens++,
    buildOverflow() {},
    prepareExport() {},
    focusDocument() {},
  });
  const button = root.getElementById("insert-menu-button");
  const menu = root.getElementById("insert-menu");
  const assertVisibility = (open) => {
    assert.equal(button["aria-expanded"], String(open));
    assert.equal(menu.classList.has("hidden"), !open);
  };

  popovers.bind();
  const unbind = popovers.bind();
  button.dispatchEvent(new Event("click"));
  assertVisibility(true);
  assert.equal(opens, 1);
  button.dispatchEvent(new Event("click"));
  assertVisibility(false);
  assert.equal(opens, 1);

  const key = new Event("keydown", { cancelable: true });
  Object.defineProperty(key, "key", { value: "ArrowDown" });
  button.dispatchEvent(key);
  assertVisibility(true);
  assert.equal(opens, 2);
  assert.equal(key.defaultPrevented, true);

  unbind();
  assertVisibility(false);
  button.dispatchEvent(new Event("click"));
  assertVisibility(false);
  assert.equal(opens, 2);
});
