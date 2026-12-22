import test from "node:test";
import assert from "node:assert/strict";
import { createAreaNavigation } from "../../frontend/js/features/workspace/area-navigation.mjs";

test("area visits and the Studio return destination survive rebinding", () => {
  const names = ["library", "workspace", "export"];
  const buttons = new Map();
  const views = new Map();
  for (const area of names) {
    const button = new EventTarget();
    button.dataset = { area };
    button.setAttribute = (key, value) => (button[key] = value);
    button.removeAttribute = (key) => delete button[key];
    buttons.set(area, button);
    views.set(area + "-view", { classList: { add() {}, remove() {} } });
  }
  const back = new EventTarget();
  const body = { dataset: { view: "library" } };
  const root = {
    body,
    querySelectorAll: (selector) =>
      selector === ".view" ? [...views.values()] : [...buttons.values()],
    getElementById: (id) => (id === "export-back" ? back : views.get(id)),
  };
  const visits = [];
  let canLeave = true;
  let libraryFocus = 0;
  const areas = createAreaNavigation({
    root,
    canNavigate: () => canLeave,
    openStudio: () => false,
    beforeShow() {},
    afterShow: (area) => visits.push(area),
    onLeave: {},
    onNavigate: {},
    focusLibraryStart: () => libraryFocus++,
  });
  const visit = areas.capture();
  areas.bind();
  areas.bind();

  buttons.get("export").dispatchEvent(new Event("click"));
  assert.deepEqual(visits, ["export"]);
  assert.equal(visit(), false);

  const studioVisit = areas.capture();
  canLeave = false;
  back.dispatchEvent(new Event("click"));
  assert.equal(body.dataset.view, "export");
  assert.equal(studioVisit(), true);

  canLeave = true;
  back.dispatchEvent(new Event("click"));
  assert.equal(body.dataset.view, "library");
  assert.equal(buttons.get("library")["aria-current"], "page");
  assert.equal(libraryFocus, 1);
  assert.equal(visit(), false);
  assert.equal(studioVisit(), false);

  buttons.get("workspace").dispatchEvent(new Event("click"));
  buttons.get("export").dispatchEvent(new Event("click"));
  back.dispatchEvent(new Event("click"));
  assert.equal(body.dataset.view, "workspace");
  assert.equal(libraryFocus, 1);
});
