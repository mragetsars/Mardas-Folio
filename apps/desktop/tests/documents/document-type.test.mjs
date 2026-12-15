import assert from "node:assert/strict";
import { test } from "node:test";
import { documentType } from "../../frontend/js/features/documents/document-type.mjs";

test("structured types come from the source rather than a saved Library label", () => {
  const model = {
    path: "/file.json",
    kind: "json",
    libraryType: "resume",
    content: JSON.stringify({
      type: "mardas-folio-sheet",
      version: 1,
      id: "sheet",
      pages: [{ id: "first", cells: [] }],
    }),
  };
  assert.equal(documentType(model).type, "sheet");
  model.path = "/file.resume.json";
  assert.equal(documentType(model).type, "json");
  model.path = "/file.json";
  model.content = '{"basics":{"name":"نویسنده"}}';
  assert.equal(documentType(model).type, "resume");
  model.content = '{"basics":{"name":"one","name":"two"}}';
  assert.equal(documentType(model).type, "json");
  model.content = '{"kind":"mardas-resume","version":2,"basics":{"name":"Ari"}}';
  assert.equal(documentType(model).type, "json");
  model.content = "{";
  assert.equal(documentType(model).type, "json");
});
