import assert from "node:assert/strict";
import test from "node:test";
import { createEditorCommandActions } from "../../frontend/js/features/workspace/editor-command-actions.mjs";

function fixture() {
  const context = {
    document: {},
    surface: {},
    canFormat: true,
    editable: true,
    history: { undo: true },
  };
  const executed = [];
  const actions = createEditorCommandActions({
    t: (key) => key,
    readContext: () => ({ ...context }),
    execute(command) {
      executed.push(command);
      return true;
    },
  });
  return { actions, context, executed };
}

test("palette and context commands recheck permission, document, cell and history", () => {
  const { actions, context, executed } = fixture();
  const bold = actions.paletteEntries().find((action) => action.id === "format-bold");
  assert.equal(bold.shortcut, "Ctrl B");
  context.canFormat = false;
  assert.equal(bold.run(), false);
  context.canFormat = true;
  assert.equal(bold.run(), true);

  const table = actions.describe("table");
  context.surface = {};
  assert.equal(table.run(), false);
  const citation = actions.describe("citation");
  context.document = {};
  assert.equal(citation.run(), false);

  const undo = actions.describe("undo");
  assert.equal(undo.enabled, true);
  context.history = {};
  assert.equal(undo.run(), false);
  assert.deepEqual(executed, ["bold"]);
});

test("the shared fallback shortcut leaves modified and handled events alone", () => {
  const { actions, executed } = fixture();
  assert.equal(actions.runOutsideEditorShortcut("b", { shiftKey: true }), false);
  assert.equal(actions.runOutsideEditorShortcut("i", { defaultPrevented: true }), false);
  assert.equal(actions.runOutsideEditorShortcut("e", {}), false);
  assert.equal(actions.runOutsideEditorShortcut("k", {}), true);
  assert.deepEqual(executed, ["link"]);
});

test("rebinding toolbar controls runs a click once and disposal releases the listener", () => {
  const { actions, executed } = fixture();
  const root = new EventTarget();
  const button = {
    disabled: false,
    dataset: { editorCommand: "italic" },
    closest: () => button,
  };
  root.contains = (control) => control === button;
  function click() {
    const event = new Event("click");
    Object.defineProperty(event, "target", { value: button });
    root.dispatchEvent(event);
  }
  actions.bindControls(root, () => assert.fail("old listener still registered"));
  const close = actions.bindControls(root, () => {});
  click();
  close();
  click();
  assert.deepEqual(executed, ["italic"]);
});
