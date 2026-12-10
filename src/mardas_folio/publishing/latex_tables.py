"""Translate HTML tables to ``longtable`` environments drawn as the PDF draws them: a hairline
frame, the header rows on a tint above a stronger rule and a hairline between body rows."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import TYPE_CHECKING

from bs4 import Tag

if TYPE_CHECKING:
    from .latex_writer import LatexWriter

_RAGGED = {"l": r"\raggedright", "c": r"\centering", "r": r"\raggedleft"}
_ALIGN = {"left": "l", "centered": "c", "right": "r"}
_SIZES = ((11, r"\scriptsize"), (8, r"\footnotesize"), (6, r"\small"))
# The frame's side: the table's own hairline, in the rule colour.
_EDGE = r"!{\color{folioline}\vrule width\arrayrulewidth}"
MAX_SPAN = 64


@dataclass
class _Cell:
    tag: Tag
    start: int
    colspan: int
    rowspan: int
    header: bool
    align: str


def _span(cell: Tag, name: str) -> int:
    try:
        return max(1, min(MAX_SPAN, int(str(cell.get(name) or 1))))
    except ValueError:
        return 1


def _alignment(cell: Tag) -> str:
    for name in cell.get_attribute_list("class"):
        match = re.fullmatch(r"table-cell--auto-(left|centered|right)", str(name))
        if match:
            return _ALIGN[match[1]]
    return "l"


def _layout(rows: list[Tag]) -> tuple[list[list[_Cell]], int]:
    carry: list[int] = []
    grid: list[list[_Cell]] = []
    columns = 0
    for row in rows:
        placed: list[_Cell] = []
        column = 0
        for cell in row.find_all(["td", "th"], recursive=False):
            while column < len(carry) and carry[column] > 0:
                column += 1
            colspan, rowspan = _span(cell, "colspan"), _span(cell, "rowspan")
            placed.append(
                _Cell(cell, column, colspan, rowspan, cell.name == "th", _alignment(cell))
            )
            if len(carry) < column + colspan:
                carry.extend([0] * (column + colspan - len(carry)))
            for index in range(column, column + colspan):
                carry[index] = rowspan
            column += colspan
        columns = max(columns, column, len(carry))
        carry = [max(0, count - 1) for count in carry]
        grid.append(placed)
    return grid, columns


def _weights(grid: list[list[_Cell]], columns: int) -> list[float]:
    longest = [1] * columns
    total = [0] * columns
    count = [0] * columns
    for row in grid:
        for cell in row:
            if cell.colspan == 1:
                size = len(cell.tag.get_text(" ", strip=True))
                longest[cell.start] = max(longest[cell.start], size)
                total[cell.start] += size
                count[cell.start] += 1
    raw = [
        min(60.0, max(4.0, longest[index] * 0.5 + (total[index] / max(1, count[index])) * 0.5))
        for index in range(columns)
    ]
    scale = sum(raw)
    floor = min(0.5 / columns, 0.06)
    shares = [max(floor, value / scale) for value in raw]
    scale = sum(shares)
    return [share / scale for share in shares]


def _measured_shares(writer: "LatexWriter", table: Tag, columns: int) -> list[float] | None:
    """Each column's share of the room left for text, from the text widths the PDF sets the
    table's columns at; the cell padding round them is the same here."""
    if writer.table_widths is None:
        return None
    widths = [max(0.0, width) for width in writer.table_widths(table)]
    room = sum(widths)
    if len(widths) != columns or room <= 0:
        return None
    return [width / room for width in widths]


def _body(writer: "LatexWriter", cell: _Cell) -> str:
    content = writer.flat(cell.tag)
    content = re.sub(r"\n{2,}", r" \\par ", content.strip())
    return rf"\foliothead{{{content}}}" if cell.header and content else content


def render_table(writer: "LatexWriter", table: Tag) -> str:
    direction = writer.direction(table)
    with writer.scope(direction) as outer:
        heading, lines = _table_lines(writer, table)
    if not lines:
        return ""
    block = writer.wrap("\n".join(lines), direction, outer)
    return "\n\n" + heading + block + "\n\n"


def _table_lines(writer: "LatexWriter", table: Tag) -> tuple[str, list[str]]:
    rows = [row for row in table.find_all("tr") if row.find_parent("table") is table]
    grid, columns = _layout(rows)
    if not columns:
        return "", []
    if columns > 24:
        writer.warnings.add("A table with more than 24 columns is typeset in very small type.")
    thead = table.find("thead")
    head_rows = sum(1 for row in rows if row.find_parent("thead") is thead) if thead else 0
    if not head_rows and rows and all(cell.header for cell in grid[0]):
        head_rows = 1
    measured = _measured_shares(writer, table, columns)
    shares = measured or _weights(grid, columns)
    # Without the PDF's measure, reserve room for headings in the actual print font before
    # allocating the remaining width by content. The collective reserve is capped at half of
    # the table so ordinary cells can still wrap and long headings can flow.
    heading_samples = [""] * columns
    for row in grid[:head_rows] if measured is None else []:
        for cell in row:
            if cell.colspan == 1:
                words = cell.tag.get_text(" ", strip=True).split()
                longest = max(words, key=len, default="")
                if len(longest) > len(heading_samples[cell.start]):
                    heading_samples[cell.start] = longest[:80]
    reserved = any(heading_samples)
    defaults = []
    for index in range(columns):
        votes = [c.align for row in grid[head_rows:] for c in row if c.start == index]
        defaults.append(max(dict.fromkeys(votes), key=votes.count) if votes else "l")

    def width(start: int, span: int) -> str:
        part = sum(shares[start : start + span])
        extra = f"+{2 * (span - 1)}\\tabcolsep" if span > 1 else ""
        if not reserved:
            return rf"\dimexpr{part:.6f}\foliotabw{extra}\relax"
        minima = "".join(
            rf"+\csname foliotabmin@{index}\endcsname"
            for index in range(start, start + span)
            if heading_samples[index]
        )
        return rf"\dimexpr{part:.6f}\foliotabflex{minima}{extra}\relax"

    def spec(start: int, span: int, align: str) -> str:
        # The cell's last line takes the padding below it; \extrarowheight gives the one above.
        return rf">{{{_RAGGED[align]}\arraybackslash}}p{{{width(start, span)}}}<{{\foliocellpad}}"

    def render_row(row: list[_Cell]) -> str:
        by_start = {cell.start: cell for cell in row}
        out: list[str] = []
        column = 0
        while column < columns:
            cell = by_start.get(column)
            if cell is None:
                out.append("")
                column += 1
                continue
            content = _body(writer, cell)
            if cell.rowspan > 1:
                content = rf"\multirow{{{cell.rowspan}}}{{=}}{{{content}}}"
            if cell.colspan > 1 or cell.align != defaults[column]:
                column_spec = spec(column, cell.colspan, cell.align)
                if column == 0:
                    column_spec = _EDGE + column_spec
                if column + cell.colspan == columns:
                    column_spec += _EDGE
                content = rf"\multicolumn{{{cell.colspan}}}{{{column_spec}}}{{{content}}}"
            out.append(content)
            column += cell.colspan
        return " & ".join(out) + r" \\"

    heading = writer.caption(table.find("caption"), table)
    if heading:
        heading += "\\nopagebreak\n"

    column_spec = "".join(spec(index, 1, defaults[index]) for index in range(columns))
    head = [r"\rowcolor{foliosoft}" + render_row(row) for row in grid[:head_rows]]
    body = [render_row(row) for row in grid[head_rows:]]
    # A hairline under every body row but the last, which the closing rule ends; a row that
    # ends a page keeps its rule, so the frame closes there too.
    body = [row + ("" if index == len(body) - 1 else r" \hline") for index, row in enumerate(body)]
    size = next((command for limit, command in _SIZES if columns >= limit), r"\foliotablesize")
    lines = [
        "{" + size + r"\foliotablesetup",
        # The text width less the cell padding on both sides of every column and the frame.
        rf"\setlength{{\foliotabw}}{{\dimexpr\linewidth-{2 * columns}\tabcolsep"
        rf"-2\arrayrulewidth\relax}}",
    ]
    if reserved:
        lines.append(r"\setlength{\foliotabflex}{\foliotabw}")
        for index, sample in enumerate(heading_samples):
            if sample:
                lines.append(
                    rf"\foliotabhead{{{index}}}{{{0.5 / columns:.6f}}}{{{writer.inline(sample)}}}"
                )
    lines.append(rf"\begin{{longtable}}{{{_EDGE}{column_spec}{_EDGE}}}")
    if head:
        lines += [r"\hline", *head, r"\folioheadrule", r"\endfirsthead"]
        lines += [r"\hline", *head, r"\folioheadrule", r"\endhead"]
    else:
        lines += [r"\hline", r"\endhead"]
    if not body:
        # A table of header rows only closes under them.
        lines += [r"\end{longtable}", "}"]
        return heading, lines
    lines += [*body, r"\hline", r"\end{longtable}", "}"]
    return heading, lines
