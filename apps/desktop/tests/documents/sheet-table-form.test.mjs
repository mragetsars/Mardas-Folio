import test from "node:test";
import assert from "node:assert/strict";

import { editableTailTable } from "../../frontend/js/features/documents/sheet-table-form.mjs";

test("the Sheet visual editor locates the last simple table and preserves its alignment and escapes", () => {
  const before = "معرفی\n\n| A |\n| --- |\n| old |\n\n";
  const table = "| City | Ref |\n| :--- | ---: |\n| تهران | ۱۲ \\| ۳ \\\\ QA |";
  const source = before + table + "\n\n";
  assert.deepEqual(editableTailTable(source), {
    start: before.length,
    end: before.length + table.length,
    rows: [
      ["City", "Ref"],
      ["تهران", "۱۲ | ۳ \\ QA"],
    ],
    alignment: [":---", "---:"],
  });
});

test("trailing tables can follow complete code blocks without treating examples as editable tables", () => {
  const table = "| City |\n| --- |\n| Tehran |";
  assert.ok(editableTailTable("~~~md\nexample\n~~~\n\n" + table));
  assert.equal(editableTailTable("~~~md\nunfinished\n\n" + table), null);
});

test("irregular, unsupported and non-trailing tables are left in the original source", () => {
  const table = "| City | Tag |\n| --- | --- |\n| Tehran | QA |";
  assert.equal(editableTailTable(table + "\n\nMore text"), null);
  assert.equal(editableTailTable("| City | Tag |\n| --- | --- |\n| Tehran |"), null);
  assert.equal(editableTailTable("| City | Tag |\n| --- | --- |\n| Tehran | \\*x |"), null);
});
