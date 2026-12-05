import test from "node:test";
import assert from "node:assert/strict";
import { applySheetContinuations } from "../../frontend/js/features/documents/sheet-continuation.mjs";
import { MAX_SHEET_PAGES } from "../../frontend/js/features/documents/sheet-source.mjs";

const cell = (id, column, markdown) => ({
  id,
  row: 0,
  column,
  markdown,
  appearance: { font_size_pt: 9 },
});
const page = (id, cells, title = "") => ({ id, title, cells });
const sheet = (...following) => ({
  layout: { rows: [1], columns: [1, 1, 1] },
  pages: [
    page("start", [cell("left", 0, "One\nTwo\nThree"), cell("right", 2, "الف\nب")]),
    ...following,
  ],
});
const plans = [
  { cellId: "right", pieces: ["الف\n", "ب"], oversized: [1] },
  { cellId: "left", pieces: ["One\n", "Two\n", "Three"] },
];

test("continues related cells together while keeping original IDs, placement and manual pages", () => {
  const emptySlots = page("reusable", [cell("unrelated", 1, "Existing")]);
  const titled = page("manual", [cell("following", 1, "Leave here")], "Following page");
  const source = sheet(emptySlots, titled);
  const snapshot = structuredClone(source);
  const result = applySheetContinuations(source, "start", plans);
  assert.deepEqual(source, snapshot);
  assert.equal(result.added, 1);
  assert.equal(result.continued, 3);
  assert.equal(result.oversized, 1);
  assert.deepEqual(
    result.sheet.pages[0].cells.map(({ id, markdown }) => [id, markdown]),
    [
      ["left", "One\n"],
      ["right", "الف\n"],
    ],
  );
  assert.equal(result.sheet.pages[1].id, "reusable");
  assert.deepEqual(
    result.sheet.pages[1].cells.map(({ column, markdown }) => [column, markdown]),
    [
      [1, "Existing"],
      [0, "Two\n"],
      [2, "ب"],
    ],
  );
  assert.equal(result.sheet.pages[2].cells[0].markdown, "Three");
  assert.deepEqual(result.sheet.pages[2].cells[0].appearance, { font_size_pt: 9 });
  assert.deepEqual(result.sheet.pages[3], titled);
  const ids = result.sheet.pages.flatMap(({ cells }) => cells.map(({ id }) => id));
  assert.equal(new Set(ids).size, ids.length);
});

test("inserts before an occupied destination and rejects lost text or page-limit changes atomically", () => {
  const occupied = page("occupied", [cell("other", 0, "Keep")]);
  const source = sheet(occupied);
  const result = applySheetContinuations(source, "start", plans);
  assert.equal(result.added, 2);
  assert.notEqual(result.sheet.pages[1].id, "occupied");
  assert.equal(result.sheet.pages[3].id, "occupied");
  assert.equal(result.sheet.pages[3].cells[0].markdown, "Keep");
  assert.equal(
    applySheetContinuations(source, "start", [{ cellId: "left", pieces: ["One"] }]),
    null,
  );
  const full = sheet(
    ...Array.from({ length: MAX_SHEET_PAGES - 1 }, (_, index) =>
      page("manual-" + index, [], "Manual"),
    ),
  );
  const snapshot = structuredClone(full);
  assert.equal(applySheetContinuations(full, "start", plans), null);
  assert.deepEqual(full, snapshot);
});
