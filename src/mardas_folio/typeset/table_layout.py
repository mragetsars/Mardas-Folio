"""Table row geometry and drawing for the native typesetter."""

from __future__ import annotations

import re
from collections.abc import Callable

from bs4.element import Tag

from .canvas import Color, Page
from .paragraph import Line


def row_drawer(
    cells: list[tuple[float, float, list[Line]]],
    x0: float,
    width: float,
    pad_x: float,
    pad_y: float,
    *,
    fill: Color | None,
    rule: Color | None,
    radius: float,
    inset: float,
    top_row: bool,
) -> Callable[[Page, float, float], None]:
    row_height = (
        max((sum(line.height for line in lines) for _, _, lines in cells), default=0.0) + 2 * pad_y
    )

    def draw(page: Page, x: float, y: float) -> None:
        if fill is not None:
            left = x + x0 + inset
            inner = width - 2 * inset
            if top_row and radius > 0:
                page.rect(
                    left,
                    y + inset,
                    inner,
                    row_height - inset,
                    fill=fill,
                    radius=max(0.0, radius - inset),
                )
                page.rect(left, y + row_height / 2, inner, row_height / 2, fill=fill)
            else:
                page.rect(left, y, inner, row_height, fill=fill)
        for cell_x, _, lines in cells:
            top = y + pad_y
            for line in lines:
                line.draw(page, x + x0 + cell_x + pad_x, top)
                top += line.height
        if rule is not None:
            page.line(x + x0, y + row_height, x + x0 + width, y + row_height, color=rule, width=0.6)

    return draw


def table_rows(node: Tag) -> tuple[list[Tag], list[Tag]]:
    """A table's header rows and all its rows, the header first: the rows of its head, or a
    first row of header cells only."""
    header_rows: list[Tag] = []
    body_rows: list[Tag] = []
    for section in node.children:
        if not isinstance(section, Tag):
            continue
        if section.name == "thead":
            header_rows.extend(tr for tr in section.find_all("tr", recursive=False))
        elif section.name in ("tbody", "tfoot"):
            body_rows.extend(tr for tr in section.find_all("tr", recursive=False))
        elif section.name == "tr":
            if (
                all(cell.name == "th" for cell in section.find_all(["td", "th"], recursive=False))
                and not body_rows
                and not header_rows
            ):
                header_rows.append(section)
            else:
                body_rows.append(section)
    return header_rows, [*header_rows, *body_rows]


def column_widths(mins: list[float], maxs: list[float], available: float) -> list[float]:
    total_max = sum(maxs)
    total_min = sum(mins)
    count = len(maxs)
    if total_max <= 0:
        return [available / count] * count
    if total_max <= available:
        extra = available - total_max
        return [m + extra * (m / total_max) for m in maxs]
    if total_min <= available:
        spare = available - total_min
        flexible = sum(max(0.0, b - a) for a, b in zip(mins, maxs, strict=True))
        if flexible <= 0:
            return [a + spare / count for a in mins]
        return [a + spare * max(0.0, b - a) / flexible for a, b in zip(mins, maxs, strict=True)]
    return [available * (a / total_min) for a in mins]


def cell_alignment(cell: Tag) -> str:
    classes = " ".join(cell.get_attribute_list("class"))
    style = str(cell.get("style") or "")
    found = re.search(r"text-align\s*:\s*(left|right|center)", style)
    if found:
        return found.group(1)
    if cell.get("align") in ("left", "right", "center"):
        return str(cell.get("align"))
    if "centered" in classes or "center" in classes:
        return "center"
    if "auto-right" in classes or "--right" in classes:
        return "right"
    if "auto-left" in classes or "--left" in classes:
        return "left"
    return "start"
