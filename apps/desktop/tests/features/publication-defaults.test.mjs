import test from "node:test";
import assert from "node:assert/strict";
import {
  OPTION_FIELDS,
  collectRenderOptions,
} from "../../frontend/js/features/export/render-options.mjs";

test("one layout, independent palette and paper controls", () => {
  assert.deepEqual(OPTION_FIELDS.style.choices, ["modern"]);
  assert.equal(OPTION_FIELDS.style.legacy, true);
  assert.equal(OPTION_FIELDS.palette.choices[0], "neutral");
  assert.deepEqual(OPTION_FIELDS.mode.choices, ["light", "dark"]);
  assert.deepEqual(collectRenderOptions({}), {});
  assert.deepEqual(collectRenderOptions({ palette: "rose", body_size_pt: "12" }), {
    palette: "rose",
    body_size_pt: 12,
  });
});
