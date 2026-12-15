import assert from "node:assert/strict";
import { test } from "node:test";
import { createStudioDesignController } from "../../frontend/js/features/export/studio-design-controller.mjs";

test("a former source read cannot replace the active Studio design", async () => {
  const oldPath = "/documents/one.json";
  const newPath = "/documents/two.json";
  let path = oldPath;
  const waiting = Promise.withResolvers();
  const output = [];
  const saved = [];
  const panel = {
    show(target) {
      output.push(target);
      this.model = target?.model ?? null;
    },
  };
  const file = (path) => ({
    path,
    kind: "json",
    content: '{"basics":{"name":"Ari"}}',
    revision: path,
  });
  const design = createStudioDesignController({
    panel,
    currentPath: () => path,
    getLocale: () => "en",
    getOptions: () => ({}),
    openDocument: () => null,
    readSource: (path) => (path === oldPath ? waiting.promise : file(path)),
    pendingDocument: () => null,
    onType: () => {},
    queueSave: (model) => saved.push(model.path),
  });

  const old = design.render();
  await Promise.resolve();
  path = newPath;
  await design.render();
  waiting.resolve(file(oldPath));
  await old;

  assert.equal(output.length, 1);
  assert.equal(panel.model.path, newPath);
  assert.equal(output[0].apply('{"basics":{"name":"New"}}'), true);
  path = null;
  assert.equal(output[0].apply('{"basics":{"name":"Stale"}}'), false);
  assert.deepEqual(saved, [newPath]);
});
