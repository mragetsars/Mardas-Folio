import assert from "node:assert/strict";
import { test } from "node:test";
import { readEngineCapabilities } from "../../frontend/js/core/engine-capabilities.mjs";

test("a malformed capability response leaves optional methods unknown", () => {
  assert.equal(readEngineCapabilities(null), null);
  assert.equal(readEngineCapabilities({ methods: ["preview.pdf", 1] }), null);
});

test("PDF rendering and optional raster preview are independent capabilities", () => {
  const base = readEngineCapabilities({ methods: ["render.document"] });
  assert.equal(base.offers("pdf"), true);
  assert.equal(base.supports("preview.pdf"), false);
  const desktop = readEngineCapabilities({
    methods: ["preview.pdf", "preview.pdf_page", "preview.pdf_release"],
    output_formats: ["pdf", "html"],
  });
  assert.equal(desktop.supports("preview.pdf"), true);
  assert.equal(desktop.offers("html"), true);
  assert.equal(desktop.offers("latex"), false);
});
