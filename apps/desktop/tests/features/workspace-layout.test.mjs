import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKSPACE_LAYOUT,
  clampWorkspaceWidth,
  fitWorkspaceWidths,
  normalizeWorkspaceLayout,
  readWorkspaceLayout,
  writeWorkspaceLayout,
} from "../../frontend/js/features/workspace/workspace-layout.mjs";

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("workspace layout normalizes visibility and bounded pane widths", () => {
  assert.deepEqual(normalizeWorkspaceLayout({}), DEFAULT_WORKSPACE_LAYOUT);
  assert.equal(clampWorkspaceWidth("sidebar", 10), 248);
  assert.equal(clampWorkspaceWidth("sidebar", 9999), 420);
  assert.equal(clampWorkspaceWidth("files", 10), 208);
  assert.equal(clampWorkspaceWidth("files", 9999), 360);
  assert.throws(() => clampWorkspaceWidth("unknown", 300), /Unknown workspace pane/);
});

test("workspace layout persists safely without making editing depend on storage", () => {
  const store = storage();
  const written = writeWorkspaceLayout(
    {
      sidebarOpen: false,
      previewOpen: true,
      sidebarWidth: 320,
      previewWidth: 620,
    },
    store,
  );
  assert.deepEqual(readWorkspaceLayout(store), written);
  assert.equal(Object.hasOwn(written, "previewOpen"), false);
  assert.equal(Object.hasOwn(written, "previewWidth"), false);

  const broken = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.deepEqual(readWorkspaceLayout(broken), DEFAULT_WORKSPACE_LAYOUT);
  assert.equal(writeWorkspaceLayout({ sidebarWidth: 280 }, broken).sidebarWidth, 280);
});

test("two side panels fit beside the document without losing preferred widths", () => {
  const preferred = {
    ...DEFAULT_WORKSPACE_LAYOUT,
    filesOpen: true,
    sidebarOpen: true,
    filesWidth: 360,
    sidebarWidth: 420,
  };
  for (const width of [842, 900, 1024, 1152, 1280]) {
    const fitted = fitWorkspaceWidths(preferred, width);
    assert.ok(width - fitted.filesWidth - fitted.sidebarWidth - 2 >= 384);
    assert.ok(fitted.filesWidth >= 208 && fitted.sidebarWidth >= 248);
  }
  assert.equal(preferred.filesWidth, 360);
  assert.equal(preferred.sidebarWidth, 420);
  assert.deepEqual(fitWorkspaceWidths(preferred, 1440), preferred);
});
