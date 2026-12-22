"""Read highlighted code blocks and compose their printed lines."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import TYPE_CHECKING

from bs4.element import Tag

from .canvas import Color, Page, mix
from .flow import Box
from .html_nodes import classes as classes_for
from .html_nodes import is_text
from .paragraph import Composer, InlineObject, Line, TextStyle
from .theme import Theme

if TYPE_CHECKING:
    from .htmlflow import Ctx


@dataclass(frozen=True, slots=True)
class CodeBlock:
    lines: list[tuple[list[tuple[str, str]], str]]
    numbers: list[str]


def read_code_block(node: Tag) -> CodeBlock | None:
    """Resolve raw and syntax-highlighted code into rows and optional gutter numbers."""
    pre = node if node.name == "pre" else node.find("pre")
    if not isinstance(pre, Tag):
        return None
    numbers: list[str] = []
    code_pre = pre
    table = node.find("table", class_="codehilitetable") if node.name != "pre" else None
    if isinstance(table, Tag):
        gutter_cell = table.find("td", class_="linenos")
        code_cell = table.find("td", class_="code")
        inner_pre = code_cell.find("pre") if isinstance(code_cell, Tag) else None
        if isinstance(inner_pre, Tag):
            code_pre = inner_pre
        if gutter_cell is not None:
            numbers = [n for n in gutter_cell.get_text().split() if n.strip()]
    return CodeBlock(_code_lines(code_pre), numbers)


def layout_code_lines(
    block: CodeBlock,
    inner: Ctx,
    *,
    composer: Composer,
    theme: Theme,
    style: TextStyle,
    pad: float,
) -> Iterator[Box]:
    """Compose code and gutter numbers into boxes in the existing frame."""
    lines, numbers = block.lines, block.numbers
    gutter = 0.0
    if numbers:
        digits = max(len(n) for n in numbers)
        gutter = theme.code_size * (0.62 * digits + 1.2)
    added = mix(theme.code, theme.muted if theme.monochrome else (0.1, 0.7, 0.3), 0.14)
    removed = mix(theme.code, theme.ink if theme.monochrome else (0.9, 0.2, 0.2), 0.14)
    highlight = mix(theme.code, theme.accent, 0.12)
    number_style = style.derive(color=theme.muted)
    text_x = inner.x + gutter
    text_width = inner.width - gutter
    face, _ = composer.face_for(style.family, style.weight, False)
    space = face.space_advance * style.size / face.upem
    count = len(lines)
    for number, (tokens, flag) in enumerate(lines):
        content: list[tuple[str, TextStyle] | tuple[InlineObject, TextStyle]] = []
        indent = 0.0
        leading_done = False
        for text, token in tokens:
            text = text.replace("\t", "    ")
            if not leading_done:
                stripped = text.lstrip(" ")
                indent += (len(text) - len(stripped)) * space
                text = stripped
                if not text:
                    continue
                leading_done = True
            color, bold, italic = theme.token_style(token) if token else (None, False, False)
            content.append(
                (
                    text,
                    style.derive(
                        color=color or style.color,
                        weight=700 if bold else 400,
                        italic=italic,
                    ),
                )
            )
        # A wrapped line continues under its own indentation, two spaces further in,
        # so a long statement still reads as one statement of its block.
        indent = min(indent, text_width * 0.6)
        hang = 2 * space
        paragraph = composer.compose(
            content or [("", style)],
            text_width - indent,
            base_style=style,
            align="left",
            direction="ltr",
            line_height=1.5,
        )
        if len(paragraph.lines) > 1:
            paragraph = composer.compose(
                content,
                text_width - indent - hang,
                base_style=style,
                align="left",
                direction="ltr",
                line_height=1.5,
            )
        background = {"added": added, "removed": removed, "hll": highlight}.get(flag)
        label_text = numbers[number] if number < len(numbers) else ""
        for index, line in enumerate(paragraph.lines):
            keep = count <= 14 or number < 1 or number >= count - 2
            yield Box(
                line.height,
                draw=_code_line_drawer(
                    line,
                    text_x + indent + (hang if index else 0.0),
                    inner.x - pad,
                    inner.width + 2 * pad,
                    background,
                    label_text if index == 0 else "",
                    number_style,
                    inner.x,
                    gutter,
                    composer,
                ),
                frames=inner.frames,
                keep=keep and not (number == count - 1 and index == len(paragraph.lines) - 1),
                baseline=line.ascent,
            )


def _code_line_drawer(
    line: Line,
    dx: float,
    frame_x: float,
    frame_width: float,
    background: Color | None,
    number: str,
    number_style: TextStyle,
    gutter_x: float,
    gutter: float,
    composer: Composer,
) -> Callable[[Page, float, float], None]:
    number_line = None
    if number and gutter:
        number_line = composer.compose(
            [(number, number_style)], 1e6, base_style=number_style, line_height=1.5, align="left"
        ).lines[0]

    def draw(page: Page, x: float, y: float) -> None:
        if background is not None:
            page.rect(x + frame_x, y, frame_width, line.height, fill=background)
        if number_line is not None:
            right = x + gutter_x + gutter - number_style.size * 0.9
            number_line.draw(
                page,
                right - number_line.width - number_line.offset,
                y + line.ascent - number_line.ascent,
            )
        line.draw(page, x + dx, y)

    return draw


def _code_lines(pre: Tag) -> list[tuple[list[tuple[str, str]], str]]:
    """Split highlighted code into lines of (text, token class) with a line flag."""
    lines: list[tuple[list[tuple[str, str]], str]] = [([], "")]

    def walk(node: Tag, token: str, flag: str) -> None:
        for child in node.children:
            if isinstance(child, Tag):
                classes = classes_for(child)
                child_flag = flag
                if "hll" in classes:
                    child_flag = "hll"
                elif any(name.endswith("--added") for name in classes):
                    child_flag = "added"
                elif any(name.endswith("--removed") for name in classes):
                    child_flag = "removed"
                child_token = next(
                    (name for name in classes if re.fullmatch(r"[a-z]{1,3}\d?", name)), token
                )
                walk(child, child_token, child_flag)
            elif is_text(child):
                parts = str(child).split("\n")
                for index, part in enumerate(parts):
                    if index:
                        lines.append(([], ""))
                    if part:
                        lines[-1][0].append((part, token))
                    if flag and (part or index == 0):
                        tokens, _ = lines[-1]
                        lines[-1] = (tokens, flag)

    walk(pre, "", "")
    while len(lines) > 1 and not lines[-1][0]:
        lines.pop()
    return lines
