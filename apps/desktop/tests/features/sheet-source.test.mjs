import test from "node:test";
import assert from "node:assert/strict";
import {
  APPEARANCE_KEYS,
  APPEARANCE_PRESETS,
  SHEET_TYPE,
  duplicateSheetCell,
  duplicateSheetPage,
  editableSheet,
  findCellPosition,
  inheritedAppearance,
  neighbourCell,
  pageDimensionsMm,
  resetAppearance,
  resizeToSlot,
  resizedPlacement,
  serializeSheet,
  setAppearance,
  sheetCellCaption,
  sheetThumbnail,
  shiftedPlacement,
} from "../../frontend/js/features/documents/sheet-source.mjs";

const layout = { rows: [1, 1, 1], columns: [1, 1, 1] };
const cell = (id, row, column, row_span = 1, column_span = 1) => ({
  id,
  row,
  column,
  row_span,
  column_span,
});

test("page sizes read like the engine: names, orientation and explicit lengths", () => {
  assert.deepEqual(pageDimensionsMm("A4"), { width: 210, height: 297 });
  assert.deepEqual(pageDimensionsMm("a4 landscape"), { width: 297, height: 210 });
  assert.deepEqual(pageDimensionsMm("Letter"), { width: 215.9, height: 279.4 });
  const custom = pageDimensionsMm("120mm 20cm");
  assert.ok(Math.abs(custom.width - 120) < 1e-9 && Math.abs(custom.height - 200) < 1e-9);
  assert.deepEqual(pageDimensionsMm("not-a-size"), { width: 210, height: 297 });
});

test("a Library thumbnail mirrors the first page's real proportions and cells", () => {
  const sheet = {
    layout: { page_size: "A4 landscape", rows: [1, 2], columns: [1, 1, 1] },
    pages: [
      { id: "a", layout: {}, cells: [cell("x", 0, 0, 1, 2), cell("y", 1, 2)] },
      { id: "b", layout: { page_size: "A5" }, cells: [] },
    ],
  };
  const picture = sheetThumbnail(sheet);
  assert.equal(picture.aspect, 1.4143);
  assert.deepEqual(picture.rows, [1, 2]);
  assert.deepEqual(picture.columns, [1, 1, 1]);
  assert.deepEqual(picture.cells, [
    [0, 0, 1, 2],
    [1, 2, 1, 1],
  ]);
  assert.equal(sheetThumbnail({ pages: [] }), null);
  assert.equal(sheetThumbnail({ layout: { rows: [] }, pages: [{ id: "p", cells: [] }] }), null);
});

test("appearance overrides are set, inherited again by omission, and reset as a level", () => {
  const page = { id: "p", cells: [] };
  setAppearance(page, "font_size_pt", 12);
  setAppearance(page, "border", false);
  assert.deepEqual(page.appearance, { font_size_pt: 12, border: false });
  setAppearance(page, "font_size_pt", "");
  assert.deepEqual(page.appearance, { border: false });
  setAppearance(page, "border", undefined);
  assert.equal("appearance" in page, false, "an empty level stores nothing");
  setAppearance(page, "fit", "none");
  resetAppearance(page);
  assert.equal("appearance" in page, false);
  assert.deepEqual(
    inheritedAppearance({ appearance: { border: true, fit: "shrink" } }, page, "sheet"),
    {},
  );
  assert.deepEqual(
    inheritedAppearance(
      { appearance: { border: true, font_size_pt: 10 } },
      { appearance: { font_size_pt: 12 } },
      "cell",
    ),
    { border: true, font_size_pt: 12 },
  );
  for (const preset of Object.values(APPEARANCE_PRESETS))
    assert.ok(Object.keys(preset).every((key) => APPEARANCE_KEYS.includes(key)));
});

test("keyboard moves and resizes stop at the grid edge and at other cells", () => {
  const first = cell("first", 0, 0, 1, 2);
  const second = cell("second", 1, 1);
  const cells = [first, second];
  assert.deepEqual(shiftedPlacement(first, cells, layout, 0, 1), {
    row: 0,
    column: 1,
    row_span: 1,
    column_span: 2,
  });
  assert.equal(shiftedPlacement(first, cells, layout, 0, 2), null, "beyond the last column");
  assert.equal(shiftedPlacement(first, cells, layout, 1, 0), null, "would cover the second cell");
  assert.equal(shiftedPlacement(first, cells, layout, -1, 0), null);
  assert.equal(resizedPlacement(first, cells, layout, 0, -1).column_span, 1);
  assert.equal(resizedPlacement(first, cells, layout, 0, -2), null, "a span cannot reach zero");
  assert.equal(
    resizedPlacement(first, cells, layout, 1, 0),
    null,
    "growing down hits the second cell",
  );
  assert.equal(resizedPlacement(first, cells, layout, 0, 1).column_span, 3);
});

test("the first free slot accounts for occupied cells and the full span of a copy", () => {
  const source = cell("original", 0, 0, 1, 2);
  const cells = [source, cell("second", 1, 1), { row: 0, column: 2 }];
  assert.deepEqual(findCellPosition(cells, layout), { row: 1, column: 0 });
  assert.deepEqual(findCellPosition(cells, layout, source), { row: 2, column: 0 });
  assert.equal(findCellPosition(cells, layout, cell("wide", 0, 0, 2, 2)), null);
});

test("duplicated Sheet pages retain their configuration and reopen with unique IDs", () => {
  const original = {
    id: "original_page_1",
    title: "جدول ماهانه",
    layout: { ...layout, page_size: "A5 landscape" },
    appearance: { border: false, fit: "none" },
    cells: [
      {
        ...cell("C".repeat(64), 0, 0, 1, 2),
        markdown: "| Product | Total |\n| --- | --- |\n| کتاب | 4 |",
        appearance: { border: true, font_size_pt: 12 },
      },
      { id: "old-cell_2", column: 2 },
    ],
  };
  const copied = duplicateSheetPage(original);
  assert.notEqual(copied.id, original.id);
  assert.deepEqual({ ...copied, id: original.id, cells: original.cells }, original);
  for (const [index, originalCell] of original.cells.entries()) {
    assert.notEqual(copied.cells[index].id, originalCell.id);
    assert.deepEqual({ ...copied.cells[index], id: originalCell.id }, originalCell);
  }
  copied.layout.rows[0] = 2;
  copied.cells[0].appearance.border = false;
  assert.equal(original.layout.rows[0], 1);
  assert.equal(original.cells[0].appearance.border, true);

  const added = duplicateSheetCell(original.cells[0], { row: 2, column: 1 });
  assert.notEqual(added.id, original.cells[0].id);
  assert.deepEqual(added, { ...original.cells[0], id: added.id, row: 2, column: 1 });
  assert.notEqual(added.appearance, original.cells[0].appearance);
  const sheet = { type: SHEET_TYPE, version: 1, id: "sheet", pages: [original, copied] };
  copied.cells.push(added);
  assert.deepEqual(editableSheet(serializeSheet(sheet)), sheet);
});

test("malformed IDs are rejected before the visual editor can duplicate a page", () => {
  const first = { id: "old_cell-1" };
  const page = { id: "old_page-1", cells: [first] };
  const sheet = { type: SHEET_TYPE, version: 1, id: "old_sheet-1", pages: [page] };
  assert.ok(editableSheet(serializeSheet(sheet)));
  for (const id of [null, "cell\n", "خانه", "C".repeat(65), { value: "cell" }]) {
    first.id = id;
    assert.equal(editableSheet(serializeSheet(sheet)), null);
  }
});

test("arrow-key navigation picks the nearest cell in that direction", () => {
  const cells = [cell("a", 0, 0), cell("b", 0, 1), cell("c", 1, 0, 1, 2), cell("d", 2, 2)];
  const [a, b, c, d] = cells;
  assert.equal(neighbourCell(a, cells, "right"), b);
  assert.equal(neighbourCell(a, cells, "down"), c);
  assert.equal(neighbourCell(b, cells, "down"), c);
  assert.equal(neighbourCell(c, cells, "up"), a);
  assert.equal(neighbourCell(a, cells, "left"), null);
  assert.equal(neighbourCell(c, cells, "down"), d);
  assert.equal(neighbourCell(d, cells, "right"), null);
});

test("a stored thumbnail is accepted only when it is a bounded, well-formed drawing", async () => {
  const { parseThumbnail } = await import("../../frontend/js/features/documents/sheet-source.mjs");
  const good = {
    aspect: 1.4143,
    rows: [1, 2],
    columns: [1, 1],
    cells: [
      [0, 0, 1, 2],
      [1, 1, 1, 1],
    ],
  };
  assert.deepEqual(parseThumbnail(JSON.stringify(good)), good);
  assert.equal(parseThumbnail("not json"), null);
  assert.equal(parseThumbnail(JSON.stringify({ ...good, aspect: 0 })), null);
  assert.equal(parseThumbnail(JSON.stringify({ ...good, rows: [] })), null);
  assert.equal(parseThumbnail(JSON.stringify({ ...good, columns: Array(30).fill(1) })), null);
  const noisy = { ...good, cells: [[0, 0, 1, 2], [5, 5, 1, 1], "x", [0, 0, 0, 1]] };
  assert.deepEqual(
    parseThumbnail(JSON.stringify(noisy)).cells,
    [[0, 0, 1, 2]],
    "bad cells are dropped",
  );
});

test("sheet cell captions show content, not Markdown syntax", () => {
  assert.equal(sheetCellCaption("```python\nprint('hi')\n```"), "print('hi')");
  assert.equal(sheetCellCaption("\n\n~~~\n\n  x = 1\n~~~"), "x = 1");
  assert.equal(sheetCellCaption("```mermaid\n```"), "mermaid", "an empty fence names its language");
  assert.equal(sheetCellCaption("$$\nE = mc^2\n$$"), "E = mc^2");
  assert.equal(sheetCellCaption("$$a + b$$"), "a + b");
  assert.equal(sheetCellCaption("| Name | Value |\n| --- | ---: |\n| a | 1 |"), "Name · Value");
  assert.equal(sheetCellCaption("<!-- note -->\n---\n## **Results**"), "Results");
  assert.equal(sheetCellCaption("- [x] [Docs](https://example.com) done"), "Docs done");
  assert.equal(sheetCellCaption("1. First *step*"), "First step");
  assert.equal(sheetCellCaption("Set my_var_name to _on_"), "Set my_var_name to on");
  assert.equal(sheetCellCaption("سلام `دنیا`"), "سلام دنیا");
  assert.equal(sheetCellCaption("x".repeat(300)).length, 100);
  assert.equal(sheetCellCaption("   \n\n"), "");
  assert.equal(sheetCellCaption(null), "");
});

test("resizing pins the opposite edges and keeps a minimum span of one", () => {
  const center = cell("a", 1, 1);
  for (const edge of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
    const row = edge.includes("n") ? 0 : 1;
    const column = edge.includes("w") ? 0 : 1;
    const slot = { row: edge.includes("n") ? 0 : 2, column: edge.includes("w") ? 0 : 2 };
    const expanded = resizeToSlot(center, edge, slot);
    assert.deepEqual(expanded, {
      row,
      column,
      row_span: edge === "w" || edge === "e" ? 1 : 2,
      column_span: edge === "n" || edge === "s" ? 1 : 2,
    });
    assert.deepEqual(resizeToSlot(expanded, edge, { row: 1, column: 1 }), {
      row: 1,
      column: 1,
      row_span: 1,
      column_span: 1,
    });
  }
  assert.deepEqual(
    resizeToSlot(center, "nw", { row: 2, column: 2 }),
    resizeToSlot(center, "se", { row: 0, column: 0 }),
  );
});
