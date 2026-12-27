"""Compose table blocks into the current document flow."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any

from bs4.element import Tag

from .flow import Box, Frame
from .html_nodes import is_text as _is_text
from .layout_primitives import (
    _BLOCKS,
    _CELL_LEADING,
    _CELL_PAD_X,
    Ctx,
    Inline,
    _int,
)
from .paragraph import Anchor, Line, TextStyle
from .table_layout import cell_alignment, column_widths, row_drawer, table_rows

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder


@dataclass(slots=True)
class TableLayout:
    builder: LayoutBuilder

    def table(self, node: Tag, ctx: Ctx) -> None:
        theme = self.builder.theme
        direction = self.builder.direction(node, ctx)
        rtl = direction == "rtl"
        caption = node.find("caption")
        if caption is not None:
            self.builder.caption(caption, ctx, before=True)
        header_rows, rows = table_rows(node)
        if not rows:
            return
        cell_style = ctx.style.derive(size=round(theme.size * 0.9, 2))
        pad_x = theme.size * _CELL_PAD_X
        pad_y = theme.size * 0.42
        leading = _CELL_LEADING
        grid, contents, widths = self._table_columns(rows, len(header_rows), cell_style, ctx)
        if not widths:
            return
        table_width = ctx.width
        frame = Frame(
            ctx.x, table_width, stroke=theme.line, line_width=0.7, radius=theme.size * 0.45
        )
        frames = (*ctx.frames, frame)
        boxes: list[Box] = []
        header_box: Box | None = None
        for row_index, cells in enumerate(grid):
            header = row_index < len(header_rows)
            placed: list[tuple[float, float, list[Line]]] = []
            column = 0
            height = 0.0
            for (cell, span), content in zip(cells, contents[row_index], strict=True):
                width = sum(widths[column : column + span])
                x_offset = sum(widths[:column])
                cell_x = (table_width - x_offset - width) if rtl else x_offset
                cell_dir = self.builder.direction(cell, replace(ctx, direction=direction))
                align = cell_alignment(cell)
                style = cell_style.derive(weight=700 if header or cell.name == "th" else 400)
                paragraph = self.builder.composer.compose(
                    content or [("", style)],
                    max(1.0, width - 2 * pad_x),
                    base_style=style,
                    align=align,
                    direction=cell_dir,
                    line_height=leading,
                )
                placed.append((cell_x, width, paragraph.lines))
                height = max(height, sum(line.height for line in paragraph.lines))
                column += span
            row_height = height + 2 * pad_y
            last = row_index == len(grid) - 1
            names = tuple(
                item.obj.name
                for _, _, lines in placed
                for line in lines
                for item in line.items
                if isinstance(item.obj, Anchor)
            )
            box = Box(
                row_height,
                draw=row_drawer(
                    placed,
                    ctx.x,
                    table_width,
                    pad_x,
                    pad_y,
                    fill=theme.soft if header else None,
                    rule=None if last else (theme.line_strong if header else theme.line),
                    radius=frame.radius,
                    inset=frame.line_width / 2,
                    top_row=row_index == 0 or header,
                ),
                frames=frames,
                names=names,
                keep=header,
            )
            if header:
                header_box = box if header_box is None else header_box
            elif header_box is not None:
                box.header = header_box
            boxes.append(box)
        self.builder.gap(theme.paragraph_space * 1.1, ctx)
        for box in boxes:
            self.builder.push(box)
        frame.first = boxes[0]
        frame.last = boxes[-1]
        if len(boxes) <= 3:
            for box in boxes[:-1]:
                box.keep = True
        self.builder.gap(theme.paragraph_space * 1.1, ctx)

    def _table_columns(
        self, rows: list[Tag], header_count: int, cell_style: TextStyle, ctx: Ctx
    ) -> tuple[list[list[tuple[Tag, int]]], list[list[list[tuple[Any, TextStyle]]]], list[float]]:
        """Each row's cells with their spans, each cell's inline content, and the width of
        each column: its content's narrowest and widest settings shared out across the measure."""
        pad_x = self.builder.theme.size * _CELL_PAD_X
        grid: list[list[tuple[Tag, int]]] = []
        columns = 0
        for row in rows:
            cells = [
                (cell, max(1, _int(cell.get("colspan"), 1)))
                for cell in row.find_all(["td", "th"], recursive=False)
            ]
            grid.append(cells)
            columns = max(columns, sum(span for _, span in cells))
        if columns == 0:
            return grid, [], []
        mins = [0.0] * columns
        maxs = [0.0] * columns
        contents: list[list[list[tuple[Any, TextStyle]]]] = []
        for row_index, cells in enumerate(grid):
            header = row_index < header_count
            row_contents = []
            column = 0
            for cell, span in cells:
                style = cell_style.derive(weight=700 if header or cell.name == "th" else 400)
                inline = Inline()
                self._cell_inline(cell, style, inline, ctx)
                content = inline.finish()
                row_contents.append(content)
                if span == 1 and column < columns:
                    measured = self.builder.composer.compose(
                        content or [("", style)], 1e6, base_style=style, line_height=_CELL_LEADING
                    )
                    mins[column] = max(mins[column], measured.min_width + 2 * pad_x)
                    maxs[column] = max(maxs[column], measured.max_width + 2 * pad_x)
                column += span
            contents.append(row_contents)
        return grid, contents, column_widths(mins, maxs, ctx.width)

    def table_widths(self, node: Tag) -> list[float]:
        """The text width of each of a table's columns, the cell padding left out, when the
        table spans the text block: another edition sizes its columns as this layout does."""
        header_rows, rows = table_rows(node)
        ctx = self.builder.root()
        ctx = replace(ctx, direction=self.builder.direction(node, ctx))
        cell_style = ctx.style.derive(size=round(self.builder.theme.size * 0.9, 2))
        widths = self._table_columns(rows, len(header_rows), cell_style, ctx)[2]
        return [width - 2 * self.builder.theme.size * _CELL_PAD_X for width in widths]

    def _cell_inline(self, cell: Tag, style: TextStyle, inline: Inline, ctx: Ctx) -> None:
        for child in list(cell.children):
            if isinstance(child, Tag) and child.name in _BLOCKS:
                if inline.visible():
                    inline.hard_break(style)
                if child.name in ("ul", "ol"):
                    for index, li in enumerate(child.find_all("li", recursive=False)):
                        if index:
                            inline.hard_break(style)
                        inline.text(
                            "• " if child.name == "ul" else f"{index + 1}. ",
                            style.derive(color=self.builder.theme.accent),
                        )
                        self.builder.inline_children(li, style, inline, ctx)
                else:
                    self._cell_inline(child, style, inline, ctx)
            elif isinstance(child, Tag):
                self.builder.inline(child, style, inline, ctx)
            elif _is_text(child):
                inline.text(str(child), style)
