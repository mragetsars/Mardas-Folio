import assert from "node:assert/strict";
import test from "node:test";
import {
  formulaPreview,
  formulaSource,
  loadFormula,
  macroUses,
  renameMacro,
  reusableLabel,
  reusableName,
} from "../../editor-src/math-formula.mjs";

test("definitions round-trip and expand without sending a definition to shared MathJax", () => {
  const source = "\\newcommand{\\folioA}{\\sqrt{2}} \\newcommand{\\folioB}{\\folioA+1} \\folioB";
  const draft = loadFormula(source);
  assert.equal(draft.definitions.length, 2);
  assert.equal(formulaSource(draft), source);
  assert.equal(formulaPreview(draft), "\\sqrt{2}+1");
  assert.equal(macroUses(draft, "folioA").length, 1);
  assert.equal(renameMacro(draft, draft.definitions[0], "folioRoot"), true);
  assert.match(formulaSource(draft), /\\newcommand\{\\folioRoot\}/);
  assert.equal(formulaPreview(loadFormula(formulaSource(draft))), "\\sqrt{2}+1");
  assert.equal(renameMacro(draft, draft.definitions[0], "folioB"), false);
});

test("unsupported definitions and active packages are preserved outside the preview", () => {
  for (const source of [
    "\\newcommand{\\f}[1]{x+#1}\\f{1}",
    "\\newcommand{\\folioA}{\\folioA}\\folioA",
    "\\def\\name{z}\\name",
    "\\gdef\\name{z}\\name",
    "\\let\\sin\\cos\\sin",
    "\\require{html}x",
    "\\definecolor{brand}{rgb}{1,0,0}\\color{brand}x",
  ]) {
    const draft = loadFormula(source);
    assert.equal(draft.nodes, null, source);
    assert.equal(formulaSource(draft), source, source);
    assert.equal(formulaPreview(draft), null, source);
  }
});

test("macro expansion has a fixed size limit", () => {
  const definitions = ["\\newcommand{\\folioA}{" + "x".repeat(200) + "}"];
  const suffixes = "ABCDEFGHIJK";
  for (let i = 1; i < suffixes.length; i++) {
    const previous = "\\folio" + suffixes[i - 1];
    definitions.push("\\newcommand{\\folio" + suffixes[i] + "}{" + previous + previous + "}");
  }
  assert.equal(formulaPreview(loadFormula(definitions.join("") + "\\folioK")), null);
});

test("bilingual names and references survive serialization and rename", () => {
  const first = reusableName("Area 2");
  const second = reusableName("ناحیه‌بندی ۲");
  assert.match(first, /^[A-Za-z]+$/);
  assert.equal(reusableLabel(first), "Area 2");
  assert.equal(reusableLabel(second), "ناحیه‌بندی ۲");
  assert.equal(reusableLabel("folioA"), "A");
  assert.equal(reusableName(""), null);
  assert.equal(reusableName("a".repeat(33)), null);
  const draft = loadFormula("\\newcommand{\\" + first + "}{x+1}\\" + first);
  assert.equal(renameMacro(draft, draft.definitions[0], second), true);
  const reopened = loadFormula(formulaSource(draft));
  assert.equal(reusableLabel(reopened.definitions[0].name), "ناحیه‌بندی ۲");
  assert.equal(macroUses(reopened, second).length, 1);
  assert.equal(formulaPreview(reopened), "x+1");
});
