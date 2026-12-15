import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDocument,
  markDocumentSaved,
  updateDocumentContent,
} from "../../frontend/js/core/documents.mjs";
import { createStudioSaves } from "../../frontend/js/features/export/studio-saves.mjs";

test("Studio writes the latest snapshot using the previous write's revision", async () => {
  const first = createDocument({ path: "/docs/one.sheet.json", revision: "original" });
  const other = createDocument({ path: "/docs/two.sheet.json", revision: "other" });
  const writes = [];
  const gate = Promise.withResolvers();
  const saves = createStudioSaves({
    async persist(model) {
      const content = model.content;
      writes.push([model.path, model.revision, content]);
      if (model === first && content === "A") await gate.promise;
      markDocumentSaved(model, { revision: "saved:" + content }, content);
      return true;
    },
    onSaved() {},
    onError: assert.fail,
  });

  updateDocumentContent(first, "A");
  saves.queue(first);
  const writing = saves.flush(first.path);
  updateDocumentContent(first, "B");
  saves.queue(first);
  updateDocumentContent(other, "second file");
  saves.queue(other);
  await saves.flush(other.path);
  gate.resolve();
  assert.equal(await writing, true);
  assert.deepEqual(writes, [
    [first.path, "original", "A"],
    [other.path, "other", "second file"],
    [first.path, "saved:A", "B"],
  ]);
  assert.equal(saves.pendingModel(first.path), null);
});

test("a failed write blocks file-based work and retains the unsaved model", async () => {
  const model = createDocument({ path: "/docs/source.resume.json", revision: "original" });
  let writes = 0;
  const saves = createStudioSaves({
    async persist() {
      writes += 1;
      return false;
    },
    onSaved: assert.fail,
    onError: assert.fail,
  });

  updateDocumentContent(model, "unsaved design");
  saves.queue(model);
  assert.equal(await saves.flush(model.path), false);
  assert.equal(await saves.flush(model.path), false);
  assert.equal(saves.pendingModel(model.path), model);
  assert.equal(model.revision, "original");
  assert.equal(writes, 1);
});
