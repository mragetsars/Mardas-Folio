"""Compose list blocks into the current document flow."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import TYPE_CHECKING

from bs4.element import Tag

from .canvas import Page
from .flow import Box
from .html_nodes import classes as _classes
from .html_nodes import is_text as _is_text
from .layout_primitives import (
    _BLOCKS,
    _BULLETS,
    PERSIAN_DIGITS,
    Checkbox,
    Ctx,
    Inline,
    _ordinal,
)
from .paragraph import InlineObject

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder


@dataclass(slots=True)
class ListLayout:
    builder: LayoutBuilder

    def list(self, node: Tag, ctx: Ctx, depth: int = 0) -> None:
        ordered = node.name == "ol"
        try:
            number = int(str(node.get("start") or "1"))
        except ValueError:
            number = 1
        reverse = node.get("reversed") is not None
        items = [child for child in node.children if isinstance(child, Tag) and child.name == "li"]
        if reverse and node.get("start") is None:
            number = len(items)
        loose = any(
            isinstance(child, Tag) and child.name == "p" for li in items for child in li.children
        )
        persian = self.builder.theme.lang.startswith("fa") and ctx.direction == "rtl"
        list_type = str(node.get("type") or "1")
        self.builder.gap(self.builder.theme.size * 0.35, ctx)
        for li in items:
            value = li.get("value")
            if value is not None:
                try:
                    number = int(str(value))
                except ValueError:
                    pass
            if ordered:
                label = _ordinal(number, list_type)
                marker = f"{label.translate(PERSIAN_DIGITS) if persian else label}."
            else:
                marker = _BULLETS[min(depth, len(_BULLETS) - 1)]
            self.list_item(li, replace(ctx, tight=not loose), marker, depth)
            number += -1 if reverse else 1
            self.builder.gap(self.builder.theme.size * (0.5 if loose else 0.22), ctx)
        self.builder.gap(self.builder.theme.paragraph_space, ctx)

    def list_item(self, li: Tag, ctx: Ctx, marker: str, depth: int) -> None:
        theme = self.builder.theme
        identifier = li.get("id")
        if identifier:
            self.builder.queue_destination(str(identifier))
        direction = self.builder.direction(li, ctx)
        ctx = replace(ctx, direction=direction)
        classes = _classes(li)
        task = "task-list-item" in classes
        checkbox = li.find("input", attrs={"type": "checkbox"}) if task else None
        marker_width = ctx.style.size * (1.55 if task else 1.45)
        child_ctx = self.builder.indented(ctx, marker_width)
        start = self.builder.mark()
        inline = Inline()
        for child in list(li.children):
            if isinstance(child, Tag) and child is checkbox:
                continue
            if isinstance(child, Tag) and child.name in ("ul", "ol"):
                self.builder.flush_inline(inline, child_ctx)
                inline = Inline()
                self.list(child, replace(child_ctx, tight=ctx.tight), depth + 1)
            elif isinstance(child, Tag) and (
                child.name in _BLOCKS or self.builder.block_like(child)
            ):
                self.builder.flush_inline(inline, child_ctx)
                inline = Inline()
                self.builder.block(child, child_ctx)
            elif isinstance(child, Tag):
                self.builder.inline(child, ctx.style, inline, child_ctx)
            elif _is_text(child):
                inline.text(str(child), ctx.style)
        if inline.visible():
            self.builder.lines(
                inline.finish(), replace(child_ctx, align="start" if ctx.tight else child_ctx.align)
            )
        elif not any(isinstance(item, Box) for item in self.builder.emitted(start)):
            self.builder.push(
                Box(ctx.style.size * ctx.leading, frames=ctx.frames, baseline=ctx.style.size)
            )
        self.builder.trim_gap()
        first = next((item for item in self.builder.emitted(start) if isinstance(item, Box)), None)
        if first is None:
            return
        rtl = direction == "rtl"
        style = ctx.style.derive(
            color=theme.accent,
            weight=700 if marker[0].isdigit() or marker[0] in "۰۱۲۳۴۵۶۷۸۹" else 400,
        )
        if task:
            checked = checkbox is not None and checkbox.get("checked") is not None
            obj: InlineObject = Checkbox(ctx.style.size, checked, theme.line_strong, theme.accent)
            mark_line = self.builder.composer.compose(
                [(obj, style)], 10000, base_style=style, line_height=1.0
            ).lines[0]
        else:
            mark_line = self.builder.composer.compose(
                [(marker, style)], 10000, base_style=style, direction=direction, line_height=1.0
            ).lines[0]
        gutter = ctx.style.size * 0.5
        if rtl:
            mark_x = ctx.x + ctx.width - marker_width + gutter
        else:
            mark_x = ctx.x + marker_width - gutter - mark_line.width
        if task:
            mark_x = ctx.x + ctx.width - ctx.style.size * 0.78 if rtl else ctx.x
        baseline = first.baseline or ctx.style.size
        draw = first.draw

        def with_marker(page: Page, x: float, y: float, draw=draw) -> None:
            mark_line.draw(page, x + mark_x - mark_line.offset, y + baseline - mark_line.ascent)
            if draw is not None:
                draw(page, x, y)

        first.draw = with_marker

    def definitions(self, node: Tag, ctx: Ctx) -> None:
        for child in node.children:
            if isinstance(child, Tag) and child.name == "dt":
                boxes_before = self.builder.mark()
                self.builder.paragraph(
                    child,
                    replace(ctx, style=ctx.style.derive(weight=700)),
                    after=self.builder.theme.size * 0.2,
                )
                for item in self.builder.emitted(boxes_before):
                    if isinstance(item, Box):
                        item.keep = True
            elif isinstance(child, Tag) and child.name == "dd":
                self.builder.blocks(
                    child, self.builder.indented(ctx, self.builder.theme.size * 1.6)
                )
            elif isinstance(child, Tag):
                self.builder.block(child, ctx)
