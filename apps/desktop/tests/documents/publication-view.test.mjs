import test from "node:test";
import assert from "node:assert/strict";

import {
  HTML_VIEWPORTS,
  latexTokens,
  viewportScale,
} from "../../frontend/js/preview/publication-view.mjs";

test("an HTML screen is scaled down to fit, never up", () => {
  assert.equal(viewportScale(HTML_VIEWPORTS.wide, 640), 0.5);
  assert.equal(viewportScale(HTML_VIEWPORTS.phone, 1200), 1);
  assert.equal(viewportScale(0, 500), 1);
  assert.equal(viewportScale(820, 0), 1);
});

test("LaTeX source is split into commands, comments and text without losing a character", () => {
  const source = "\\documentclass{article}\n% a comment\n50\\% of \\textbf{x} \\\\ done";
  const tokens = latexTokens(source);
  assert.equal(tokens.map((token) => token.value).join(""), source);
  assert.deepEqual(
    tokens.filter((token) => token.kind === "command").map((token) => token.value),
    ["\\documentclass", "\\%", "\\textbf", "\\\\"],
  );
  assert.deepEqual(
    tokens.filter((token) => token.kind === "comment").map((token) => token.value),
    ["% a comment"],
  );
});

test("Persian text in LaTeX source stays text", () => {
  const source = "\\begin{persian}سلام\\end{persian}";
  assert.deepEqual(
    latexTokens(source).map((token) => [token.kind, token.value]),
    [
      ["command", "\\begin"],
      ["text", "{persian}سلام"],
      ["command", "\\end"],
      ["text", "{persian}"],
    ],
  );
});
