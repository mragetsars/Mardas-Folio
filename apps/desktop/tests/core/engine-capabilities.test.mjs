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
  assert.equal(base.pdfPreview, false);
  const desktop = readEngineCapabilities({
    methods: ["preview.pdf", "preview.pdf_page", "preview.pdf_release"],
    output_formats: ["pdf", "html"],
  });
  assert.equal(desktop.supports("preview.pdf"), true);
  assert.equal(desktop.pdfPreview, true);
  assert.equal(desktop.offers("html"), true);
  assert.equal(desktop.offers("latex"), false);
});

test("raster preview is unavailable when any method in its lifecycle is missing", () => {
  const complete = ["preview.pdf", "preview.pdf_page", "preview.pdf_release"];
  for (const missing of complete) {
    const methods = complete.filter((method) => method !== missing);
    const capabilities = readEngineCapabilities({ methods });
    assert.equal(capabilities.pdfPreview, false, missing);
    for (const method of methods) assert.equal(capabilities.supports(method), true);
  }
});
