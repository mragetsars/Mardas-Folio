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

function atByteLimit(type, character, limit) {
  const characterBytes = Buffer.byteLength(character);
  let source;
  if (type === "sheet") {
    const pages = Array.from({ length: 40 }, (_, index) => ({
      id: `page-${index}`,
      cells: [{ id: `cell-${index}`, markdown: "" }],
    }));
    const data = { type: "mardas-folio-sheet", version: 1, id: "size", pages };
    const overhead = Buffer.byteLength(JSON.stringify(data));
    const padding = character.repeat(
      Math.floor((limit - overhead - 1) / (pages.length * characterBytes)),
    );
    for (const page of pages) page.cells[0].markdown = padding;
    source = JSON.stringify(data);
  } else {
    const data = { kind: "mardas-resume", version: 1, basics: { name: "Ava" }, auditText: "" };
    const overhead = Buffer.byteLength(JSON.stringify(data));
    data.auditText = character.repeat(Math.floor((limit - overhead - 1) / characterBytes));
    source = JSON.stringify(data);
  }
  return source + " ".repeat(limit - Buffer.byteLength(source));
}

for (const [type, limit] of [
  ["sheet", 8 * 1024 * 1024],
  ["resume", 4 * 1024 * 1024],
]) {
  test(`${type} detection counts UTF-8 bytes at the source limit`, () => {
    for (const character of ["a", "ش", "🧪"]) {
      const content = atByteLimit(type, character, limit);
      assert.equal(Buffer.byteLength(content), limit);
      const model = { path: "/reference.json", kind: "json", content: content.slice(0, -1) };
      assert.equal(documentType(model).type, type, "one byte below the limit");
      model.content = content;
      assert.equal(documentType(model).type, type, "exactly at the limit");
      model.content += " ";
      assert.equal(documentType(model).type, "json", "one byte above the limit");
    }
  });
}
