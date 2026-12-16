import assert from "node:assert/strict";
import { test } from "node:test";

import { createExportPreviewSession } from "../../frontend/js/features/export/preview-session.mjs";

test("only pages belonging to the current print are sent to the engine", async () => {
  const calls = [];
  const released = [];
  let finish;
  let entered;
  const started = new Promise((resolve) => (entered = resolve));
  const held = new Promise((resolve) => (finish = resolve));
  const preview = createExportPreviewSession({
    isOpen: () => true,
    isPublishing: () => false,
    read(id, page, width) {
      calls.push({ id, page, width });
      entered();
      return held;
    },
    release: async (id) => released.push(id),
  });

  preview.rememberPrint("print-a", preview.revision);
  const first = preview.loadPage("print-a", 1, () => true, 600);
  await started;
  const queued = preview.loadPage("print-a", 2, () => true, 600);
  preview.invalidate();
  preview.rememberPrint("late-print", preview.revision - 1);
  assert.deepEqual(await preview.loadPage("late-print", 1, () => true, 600), {});
  finish({ png_base64: "a" });
  assert.deepEqual(await first, { png_base64: "a" });
  assert.deepEqual(await queued, {});
  await preview.releaseCache();
  assert.deepEqual(calls, [{ id: "print-a", page: 1, width: 600 }]);
  assert.deepEqual(released, ["late-print"]);
});

test("publication cancels the queued preview and waits for active work", async () => {
  let finish;
  let entered;
  const started = new Promise((resolve) => (entered = resolve));
  const held = new Promise((resolve) => (finish = resolve));
  const cancelled = [];
  let runs = 0;
  const preview = createExportPreviewSession({
    isOpen: () => true,
    isPublishing: () => false,
    draw() {
      runs += 1;
      preview.beginRequest("preview-1");
      entered();
      return held;
    },
    cancel: async (id) => cancelled.push(id),
  });
  preview.schedule(0, () => true);
  await started;
  preview.schedule(0, () => true);
  const drained = preview.yieldEngine();
  finish();
  await drained;
  assert.equal(runs, 1);
  assert.deepEqual(cancelled, ["preview-1"]);
  assert.equal(preview.dirty, true);
});
