import assert from "node:assert/strict";
import test from "node:test";
import { mathTools } from "../../editor-src/math-catalog.mjs";
import {
  formulaInput,
  formulaSyntax,
  mathStructure,
  mathText,
  readMath,
  validMathDraft,
  writeMath,
} from "../../editor-src/math-model.mjs";

function roundTrip(source) {
  const visual = readMath(source);
  assert.ok(visual, source);
  const exported = writeMath(visual);
  assert.equal(writeMath(readMath(exported)), exported);
  return { visual, exported };
}

test("recursive fractions, optional roots, scripts, and styled text round trip", () => {
  const { visual, exported } = roundTrip(
    "\\frac{x^2}{\\sqrt[3]{\\alpha+1}}+\\textcolor{blue}{\\text{ساده}}",
  );
  assert.equal(visual[1].args[0][1].kind, "script");
  assert.equal(visual[1].args[1][1].optional[0].value, "3");
  assert.equal(exported, "\\frac{x^{2}}{\\sqrt[3]{\\alpha+1}}+\\textcolor{blue}{\\text{ساده}}");
  visual[1].args[1][1].optional[0].value = "5";
  assert.match(writeMath(visual), /sqrt\[5\]/);
});

test("matrices, cases, aligned lines, delimiters and stacked limits", () => {
  for (const source of [
    "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}",
    "\\begin{cases}x^2 & x>0 \\\\ 0 & \\text{otherwise}\\end{cases}",
    "\\begin{aligned}x &= 1 \\\\ y &=\\frac12\\end{aligned}",
    "\\sum_{\\substack{i=1\\\\i\\ne2}}^n",
    "\\int_0^1 \\left(1+x\\right)\\,dx",
  ])
    roundTrip(source);
});

test("unknown commands, unsafe or ambiguous syntax and excessive nesting stay outside the form", () => {
  for (const source of [
    "\\newcommand{\\f}{x}\\f",
    "\\href{https://example.invalid}{x}",
    "x % comment\n+y",
    "\\sqrt{x",
    "\\left) x \\right[",
    "\\begin{matrix}x\\\\[2pt]y\\end{matrix}",
    "{".repeat(30) + "a" + "}".repeat(30),
    "x".repeat(16_385),
  ])
    assert.equal(readMath(source), null, source);
  assert.equal(formulaSyntax("x\n\ny", true), false);
  assert.equal(formulaSyntax("x\ny", false), false);
  assert.equal(formulaSyntax("a\\$", false), true);
  assert.equal(formulaSyntax("a\\\\$", false), false);
  assert.equal(formulaInput("$$\n\\sqrt{2}\n$$"), "\\sqrt{2}");
});

test("palette constructors produce readable syntax and escape literal values", () => {
  for (const tool of mathTools) {
    const node = mathStructure(tool);
    const draft = [mathText("x"), node, mathText("y")];
    assert.ok(validMathDraft(draft), tool.name[0]);
    assert.ok(readMath(writeMath(draft)), tool.name[0]);
  }
  assert.equal(writeMath([mathText("50% & $5")]), "50\\% \\& \\$5");
  assert.equal(readMath("\\alphabeta"), null);
});

test("column alignment and independent delimiters round-trip without changing operands", () => {
  const source = "\\left[\\begin{array}{|l|cr|}a & b & c \\\\ 1 & 2 & 3\\end{array}\\right)";
  const nodes = readMath(source);
  const fence = nodes[1];
  assert.equal(fence.right, ")");
  assert.equal(fence.body[1].alignment, "|l|cr|");
  fence.body[1].alignment = "|c|cr|";
  const serialized = writeMath(nodes);
  assert.match(serialized, /\\begin\{array\}\{\|c\|cr\|\}/);
  assert.equal(writeMath(readMath(serialized)), serialized);
  assert.equal(readMath("\\begin{array}{@{}c}a\\end{array}"), null);
  assert.equal(readMath("\\begin{array}{c}a&b\\end{array}"), null);
});
