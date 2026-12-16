import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDocumentParams,
  defaultOutputPath,
  validateExportSelection,
} from "../../frontend/js/features/export/export-request.mjs";
test("Unicode output path", () => {
  assert.equal(defaultOutputPath("C:\\پروژه\\گزارش.md"), "C:\\پروژه\\گزارش.pdf");
  assert.equal(defaultOutputPath("/tmp/a.markdown"), "/tmp/a.pdf");
});
test("path validation", () => {
  assert.deepEqual(validateExportSelection({ sourcePath: "", outputPath: "" }), [
    "source_required",
    "output_required",
  ]);
  assert.deepEqual(validateExportSelection({ sourcePath: "a.docx", outputPath: "a.docx" }), [
    "source_markdown",
    "output_pdf",
    "paths_differ",
  ]);
  for (const suffix of ["mdown", "MKD"]) {
    assert.deepEqual(
      validateExportSelection({ sourcePath: `chapter.${suffix}`, outputPath: "chapter.pdf" }),
      ["source_project_markdown"],
    );
  }
  assert.deepEqual(
    validateExportSelection({ sourcePath: "a.txt", outputPath: "a.tex", format: "latex" }),
    [],
  );
  assert.deepEqual(
    validateExportSelection({ sourcePath: "a.sheet.json", outputPath: "a.htm", format: "html" }),
    [],
  );
  assert.equal(defaultOutputPath("C:\\پروژه\\فرمول.sheet.json", "latex"), "C:\\پروژه\\فرمول.tex");
});
test("sidecar request contract", () => {
  const p = buildDocumentParams({
    sourcePath: "/tmp/a.md",
    outputPath: "/tmp/a.pdf",
    overrides: { toc: false },
  });
  assert.equal(p.discover_config, true);
  assert.deepEqual(p.options, { toc: false });
  assert.equal(p.options.toc, false);
});
