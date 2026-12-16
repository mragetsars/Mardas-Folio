import assert from "node:assert/strict";
import test from "node:test";

import { createDocumentSearch } from "../../frontend/js/features/documents/document-search.mjs";

test("rebinding search controls attaches each action once", () => {
  const elements = new Map();
  let focusCount = 0;
  let expanded = "false";
  const search = createDocumentSearch({
    query(selector) {
      if (!elements.has(selector)) elements.set(selector, new EventTarget());
      return elements.get(selector);
    },
  });
  search.bind();
  const oldToggle = elements.get("#toggle-replace");
  const toggle = new EventTarget();
  toggle.getAttribute = () => expanded;
  toggle.setAttribute = (_name, value) => (expanded = value);
  elements.set("#toggle-replace", toggle);
  elements.set("#find-replace-row", { classList: { toggle() {} } });
  elements.get("#find-query").focus = () => (focusCount += 1);

  search.bind();
  search.bind();
  oldToggle.dispatchEvent(new Event("click"));
  assert.equal(focusCount, 0);
  toggle.dispatchEvent(new Event("click"));
  assert.equal(focusCount, 1);
  assert.equal(expanded, "true");
});
