"""Compose footnote blocks into the current document flow."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import TYPE_CHECKING

from bs4.element import Tag

from .canvas import Page, mix
from .flow import Box
from .html_nodes import classes as _classes
from .html_nodes import is_text as _is_text
from .layout_primitives import (
    _BLOCKS,
    Ctx,
    Inline,
)

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder


@dataclass(slots=True)
class FootnoteLayout:
    builder: LayoutBuilder

    def footnotes(self, node: Tag, ctx: Ctx) -> None:
        """Page-local notes go to the foot of the page that cites them; others are endnotes."""
        theme = self.builder.theme
        local = "footnotes--local" in _classes(node)
        direction = self.builder.direction(node, ctx)
        base = self.builder.root() if local else ctx
        note_ctx = replace(
            base,
            direction=direction,
            align="start",
            style=base.style.derive(size=theme.small_size, color=mix(theme.ink, theme.muted, 0.3)),
            leading=1.42,
        )
        note_list = node.find(["ol", "ul"])
        items = (
            [li for li in note_list.find_all("li", recursive=False)]
            if isinstance(note_list, Tag)
            else []
        )
        if not items:
            return
        placed_inline = False
        for index, li in enumerate(items):
            boxes = self.footnote_item(li, note_ctx, index + 1)
            if not boxes:
                continue
            references = [
                str(link.get("href") or "").lstrip("#")
                for link in li.find_all("a", class_="footnote-backref")
            ]
            target = self._citing_box(references) if local else None
            if target is not None:
                target.notes = (*target.notes, *boxes)
                continue
            if not placed_inline:
                self.note_rule_box(ctx)
                placed_inline = True
            for box in boxes:
                box.frames = ctx.frames
                self.builder.push(box)
            self.builder.gap(theme.size * 0.25, ctx)

    def note_rule_box(self, ctx: Ctx) -> None:
        theme = self.builder.theme
        self.builder.gap(theme.size * 1.4, ctx)
        color = theme.line
        width = ctx.width * 0.3
        x0 = ctx.x + (ctx.width - width if ctx.direction == "rtl" else 0.0)

        def draw(page: Page, x: float, y: float) -> None:
            page.line(x + x0, y + 1, x + x0 + width, y + 1, color=color, width=0.6)

        self.builder.push(Box(theme.size * 0.7, draw=draw, frames=ctx.frames, keep=True))

    def _citing_box(self, references: list[str]) -> Box | None:
        wanted = set(references)
        if not wanted:
            return None
        for item in self.builder.previous_items():
            if isinstance(item, Box) and wanted.intersection(item.names):
                return item
        return None

    def footnote_item(self, li: Tag, ctx: Ctx, number: int) -> list[Box]:
        theme = self.builder.theme
        style = ctx.style
        marker_node = li.find(class_="footnote-marker")
        marker = marker_node.get_text(strip=True) if marker_node is not None else f"{number}."
        body = li.find(class_="footnote-body") or li
        children = [
            child
            for child in body.children
            if not (
                isinstance(child, Tag)
                and (child is marker_node or "footnote-backrefs" in _classes(child))
            )
            and (isinstance(child, Tag) or _is_text(child))
        ]
        # Back-links close the last run of text, as GitHub prints them.
        last_text = max(
            (
                index
                for index, child in enumerate(children)
                if not (isinstance(child, Tag) and child.name in _BLOCKS and child.name != "p")
                and (isinstance(child, Tag) or str(child).strip())
            ),
            default=-1,
        )
        rendered = {
            id(link)
            for child in children
            if isinstance(child, Tag)
            for link in child.find_all("a", class_="footnote-backref")
        }
        backrefs = [
            link for link in li.find_all("a", class_="footnote-backref") if id(link) not in rendered
        ]
        block_ctx = replace(ctx, tight=True, align="start")
        spacing = theme.size * 0.3

        def add_backrefs(inline: Inline) -> None:
            for link in backrefs:
                inline.text(" ", style)
                inline.raw(
                    link.get_text(strip=True) or "\u21a9",
                    style.derive(link=str(link.get("href") or ""), color=theme.accent),
                )

        def build() -> None:
            inline = Inline()
            inline.raw(marker, style.derive(weight=700, color=theme.accent))
            inline.raw(" ", style)
            fresh = True

            def flush() -> None:
                nonlocal inline, fresh
                if inline.visible():
                    self.builder.lines(inline.finish(), ctx)
                    self.builder.gap(spacing, ctx)
                inline = Inline()
                fresh = False

            for index, child in enumerate(children):
                if isinstance(child, Tag) and child.name == "p":
                    if inline.visible() and not fresh:
                        flush()
                    self.builder.inline_children(child, style, inline, ctx)
                    fresh = False
                elif isinstance(child, Tag) and (
                    child.name in _BLOCKS or self.builder.block_like(child)
                ):
                    flush()
                    self.builder.block(child, block_ctx)
                    self.builder.gap(spacing, ctx)
                elif isinstance(child, Tag):
                    self.builder.inline(child, style, inline, ctx)
                    fresh = False
                else:
                    inline.text(str(child), style)
                    fresh = False
                if index == last_text:
                    add_backrefs(inline)
            if last_text < 0:
                add_backrefs(inline)
            if inline.visible():
                self.builder.lines(inline.finish(), ctx)

        boxes = self.builder.capture(build)
        identifier = li.get("id")
        if boxes and identifier:
            boxes[0].names = (*boxes[0].names, str(identifier))
            boxes[0].dests = (*boxes[0].dests, str(identifier))
        for box in boxes:
            box.keep = False
            box.frames = ()
        if boxes:
            boxes[-1].height += theme.size * 0.2
        return boxes
