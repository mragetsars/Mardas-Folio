import test from "node:test";
import assert from "node:assert/strict";
import { bindWorkspaceMenu } from "../../frontend/js/features/workspace/workspace-menu.mjs";

test("rebinding a workspace menu replaces its click and keyboard handlers", () => {
  const calls = [];
  const menu = new EventTarget();
  menu.ownerDocument = new EventTarget();
  menu.querySelectorAll = () => [];
  const trigger = new EventTarget();
  menu.contains = (target) => target === menu;
  trigger.contains = (target) => target === trigger;
  function pointerDown(target) {
    const pointer = new Event("pointerdown");
    Object.defineProperty(pointer, "target", { value: target });
    menu.ownerDocument.dispatchEvent(pointer);
  }
  bindWorkspaceMenu({ menu, trigger, toggle: (...args) => calls.push(["old", ...args]) });
  const unbind = bindWorkspaceMenu({
    menu,
    trigger,
    toggle: (...args) => calls.push(["current", ...args]),
  });

  trigger.dispatchEvent(new Event("click"));
  const key = new Event("keydown", { cancelable: true });
  Object.defineProperty(key, "key", { value: "ArrowDown" });
  trigger.dispatchEvent(key);
  assert.deepEqual(calls, [["current"], ["current", true]]);
  assert.equal(key.defaultPrevented, true);
  pointerDown(trigger);
  pointerDown(menu);
  pointerDown(menu.ownerDocument);
  assert.deepEqual(calls, [["current"], ["current", true], ["current", false]]);

  unbind();
  trigger.dispatchEvent(new Event("click"));
  pointerDown(menu.ownerDocument);
  assert.equal(calls.length, 3);
});
