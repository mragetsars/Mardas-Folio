"""Native math typesetting: parsing TeX and laying it out with the MATH table."""

from __future__ import annotations

import pytest

from mardas_folio.typeset import mathparse as mp
from mardas_folio.typeset.canvas import Page
from mardas_folio.typeset.fonts import library
from mardas_folio.typeset.mathlayout import MathFormula, MBox, math_char, typeset


def _text_box(text: str, size: float, bold: bool, italic: bool, color) -> MBox:
    return MBox(width=len(text) * size * 0.5, height=size * 0.7, depth=size * 0.2)


def _formula(source: str, *, display: bool = True, size: float = 10.0) -> MathFormula:
    face, _ = library().face("Libertinus Math")
    formula, unknown = typeset(source, face=face, size=size, display=display, text_box=_text_box)
    assert not unknown
    return formula


def test_parser_builds_structures_for_the_supported_vocabulary() -> None:
    items = mp.parse(r"\frac{a}{b} + \sqrt[3]{x} \sum_{i=1}^{n} \left( y \right)").items
    kinds = [type(item).__name__ for item in items]
    assert kinds == ["Frac", "Sym", "Root", "Scripts", "Fenced"]
    assert isinstance(items[3].base, mp.BigOp) and items[3].sup and items[3].sub
    matrix = mp.parse(r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}").items[0]
    assert isinstance(matrix, mp.Array) and len(matrix.rows) == 2 and len(matrix.rows[0]) == 2
    assert mp.parse(r"x^2 \tag{3}").tag == "3"


def test_parser_reports_unknown_commands_and_rejects_broken_input() -> None:
    assert mp.parse(r"\unknowncommand x").unknown == {r"\unknowncommand"}
    with pytest.raises(mp.MathSyntaxError):
        mp.parse(r"\left( x")
    with pytest.raises(mp.MathSyntaxError):
        mp.parse("{" * 100 + "}" * 100)


def test_letters_map_to_mathematical_alphanumerics() -> None:
    assert math_char("x", "italic") == "\U0001d465"
    assert math_char("h", "italic") == "ℎ"
    assert math_char("R", "double") == "ℝ"
    assert math_char("2", "upright") == "2"
    assert mp.parse("a-b").items[1].char == "−"


def test_display_fractions_and_limits_are_taller_than_inline_ones() -> None:
    display = _formula(r"\sum_{k=1}^{n} \frac{1}{k}")
    inline = _formula(r"\sum_{k=1}^{n} \frac{1}{k}", display=False)
    assert display.ascent + display.descent > inline.ascent + inline.descent
    assert display.width < inline.width * 1.6


def test_delimiters_grow_with_their_content() -> None:
    small = _formula(r"\left( x \right)")
    large = _formula(r"\left( \frac{\frac{a}{b}}{\frac{c}{d}} \right)")
    assert large.ascent + large.descent > 1.8 * (small.ascent + small.descent)


def test_formulas_draw_glyphs_and_rules_on_a_page() -> None:
    formula = _formula(r"\frac{-b \pm \sqrt{b^2-4ac}}{2a}")
    page = Page(200, 200)
    formula.draw(page, 10, 100)
    kinds = {op[0] for op in page.ops}
    assert {"text", "rect"} <= kinds
    texts = [op[3].text for op in page.ops if op[0] == "text"]
    assert any("−" in text for text in texts)
