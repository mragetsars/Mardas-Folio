"""Compose formula blocks into the current document flow."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from .canvas import Color, Page
from .flow import Box
from .layout_primitives import (
    Ctx,
    LineObject,
)
from .mathlayout import MathFormula, MBox, typeset
from .mathparse import MathSyntaxError
from .paragraph import InlineObject, TextStyle

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder


@dataclass(slots=True)
class FormulaLayout:
    builder: LayoutBuilder

    def _math_text(self, text: str, size: float, bold: bool, italic: bool, color: Color) -> MBox:
        style = self.builder.body.derive(
            size=size, weight=700 if bold else 400, italic=italic, color=color
        )
        line = self.builder.composer.compose(
            [(text, style)], 1e6, base_style=style, line_height=1.0, align="left"
        ).lines[0]
        box = MBox(width=line.width, height=line.ascent, depth=line.descent)
        box.items.append(
            (
                "text",
                0.0,
                0.0,
                lambda page, x, baseline, line=line: line.draw(
                    page, x - line.offset, baseline - line.ascent
                ),
            )
        )
        return box

    def tex_source(self, source: str, style: TextStyle) -> LineObject:
        """A formula's TeX as written, in the code face: math off, or a formula that failed."""
        fallback = style.derive(
            family=self.builder.theme.mono_family,
            size=style.size * 0.9,
            color=self.builder.theme.accent,
        )
        line = self.builder.composer.compose(
            [(source.strip(), fallback)], 1e6, base_style=fallback, line_height=1.0, align="left"
        ).lines[0]
        return LineObject(line)

    def formula(self, source: str, style: TextStyle, *, display: bool) -> InlineObject:
        if not self.builder.theme.typeset_math:
            return self.tex_source(source, style)
        try:
            formula, unknown = typeset(
                source,
                face=self.builder.math_face,
                size=style.size,
                display=display,
                color=style.color,
                text_box=self._math_text,
            )
        except (MathSyntaxError, RecursionError, IndexError, KeyError) as exc:
            self.builder.warn(
                "math", f"A formula could not be typeset ({exc}); its TeX source is shown instead."
            )
            return self.tex_source(source, style)
        if unknown:
            self.builder.warn(
                "math", "Unsupported TeX commands were shown as text: " + ", ".join(sorted(unknown))
            )
        return formula

    def display_math(self, source: str, ctx: Ctx, *, number: str = "") -> None:
        theme = self.builder.theme
        style = ctx.style.derive(size=ctx.style.size * 1.02)
        formula = self.formula(source, style, display=True)
        number_line = None
        if not number and isinstance(formula, MathFormula) and formula.tag:
            number = f"({formula.tag})"
        if number:
            number_style = ctx.style.derive(color=theme.muted)
            number_line = self.builder.composer.compose(
                [(number, number_style)], 1e6, base_style=number_style, line_height=1.0
            ).lines[0]
        reserve = (number_line.width + theme.size * 1.5) * 2 if number_line else 0.0
        available = ctx.width - reserve
        if formula.width > available and available > 0:
            factor = max(0.55, available / formula.width)
            formula = self.formula(source, style.derive(size=style.size * factor), display=True)
        self.builder.gap(theme.size * 0.75, ctx)
        height = formula.ascent + formula.descent + theme.size * 0.3
        baseline = formula.ascent + theme.size * 0.15
        x0 = ctx.x + (ctx.width - formula.width) / 2
        rtl = theme.direction == "rtl"
        number_x = ctx.x if rtl else ctx.x + ctx.width - (number_line.width if number_line else 0.0)

        def draw(page: Page, x: float, y: float) -> None:
            formula.draw(page, x + x0, y + baseline)
            if number_line is not None:
                number_line.draw(
                    page, x + number_x - number_line.offset, y + baseline - number_line.ascent
                )

        self.builder.push(Box(height, draw=draw, frames=ctx.frames, baseline=baseline))
        self.builder.gap(theme.size * 0.75, ctx)
