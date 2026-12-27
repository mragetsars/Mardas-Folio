"""Compose contents blocks into the current document flow."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any

from bs4.element import Tag

from .canvas import Page
from .flow import Box
from .layout_primitives import (
    Ctx,
    _plain,
)
from .paragraph import Line, TextStyle

if TYPE_CHECKING:
    from .htmlflow import LayoutBuilder


@dataclass(slots=True)
class ContentsLayout:
    builder: LayoutBuilder

    def toc_entry(
        self,
        ctx: Ctx,
        *,
        number: str,
        title: str,
        target: str,
        level: int,
        strong: bool,
    ) -> None:
        theme = self.builder.theme
        indent = theme.size * 1.4 * max(0, level - 1)
        entry_ctx = self.builder.indented(ctx, indent)
        style = entry_ctx.style.derive(
            weight=700 if strong else 400,
            color=theme.heading if strong else theme.ink,
            link="#" + target,
        )
        rtl = entry_ctx.direction == "rtl"
        content: list[tuple[Any, TextStyle]] = []
        if number:
            content.append(
                (
                    number,
                    style.derive(
                        color=theme.accent,
                        weight=700,
                        family=theme.mono_family,
                        size=style.size * 0.86,
                    ),
                )
            )
            content.append((" ", style))
        content.append((title, style))
        page_column = theme.size * 3.2
        text_ctx = replace(
            entry_ctx,
            width=entry_ctx.width - page_column,
            x=entry_ctx.x + (page_column if rtl else 0.0),
        )
        paragraph = self.builder.composer.compose(
            content,
            text_ctx.width,
            base_style=style,
            align="start",
            direction=entry_ctx.direction,
            line_height=1.45,
        )
        labels = self.builder.page_labels
        number_style = style.derive(color=theme.muted, weight=400, link="#" + target)
        composer = self.builder.composer
        lines = paragraph.lines
        leader_color = theme.line_strong
        for index, line in enumerate(lines):
            last = index == len(lines) - 1
            x_text = text_ctx.x
            column = entry_ctx.x if rtl else entry_ctx.x + entry_ctx.width
            line_left = text_ctx.x + line.offset

            def draw(
                page: Page,
                x: float,
                y: float,
                line: Line = line,
                last: bool = last,
                line_left: float = line_left,
                x_text: float = x_text,
                column: float = column,
            ) -> None:
                line.draw(page, x + x_text, y)
                label = labels.get(target, "") if last else ""
                if not label:
                    return
                number_line = composer.compose(
                    [(label, number_style)], 1e6, base_style=number_style, line_height=1.45
                ).lines[0]
                baseline = y + line.ascent
                if rtl:
                    number_x = x + column
                    start = number_x + number_line.width + 4
                    end = x + line_left - 4
                else:
                    number_x = x + column - number_line.width
                    start = x + line_left + line.width + 4
                    end = number_x - 4
                number_line.draw(page, number_x - number_line.offset, baseline - number_line.ascent)
                if end - start > 6:
                    page.line(
                        start,
                        baseline - 1.2,
                        end,
                        baseline - 1.2,
                        color=leader_color,
                        width=0.8,
                        dash=(0.01, 3.2),
                        cap=1,
                    )

            self.builder.push(
                Box(
                    line.height,
                    draw=draw,
                    frames=ctx.frames,
                    keep=strong or index < len(lines) - 1,
                    baseline=line.ascent,
                )
            )

    def contents(
        self, entries: Iterable[tuple[int, str, str, str]], label: str, depth: int
    ) -> None:
        theme = self.builder.theme
        ctx = self.builder.root()
        style = ctx.style.derive(
            family=theme.heading_family,
            rtl_family=theme.heading_rtl_family,
            size=theme.heading_size(2),
            weight=700,
            color=theme.heading,
        )
        self.builder.lines(
            [(label, style)], replace(ctx, align="start"), keep=True, leading=1.3, style=style
        )
        self.builder.gap(theme.size * 0.9, ctx)
        for level, title, identifier, number in entries:
            if level > depth or not identifier:
                continue
            if level == 1:
                self.builder.gap(theme.size * 0.35, ctx)
            self.toc_entry(
                ctx,
                number=str(number or ""),
                title=_plain(title),
                target=str(identifier),
                level=level,
                strong=level == 1,
            )
        self.builder.gap(theme.paragraph_space * 2, ctx)

    def reference_list(self, node: Tag, ctx: Ctx) -> None:
        theme = self.builder.theme
        heading = node.find(["h1", "h2", "h3"])
        if heading is not None:
            self.builder.heading(heading, 3, ctx)
        for li in node.find_all("li"):
            link = li.find("a", href=True)
            if link is None:
                continue
            target = str(link["href"]).lstrip("#")
            number_node = li.find(class_="md2pdf-reference-list-number")
            title_node = li.find(class_="md2pdf-reference-list-title")
            number = number_node.get_text(" ", strip=True) if number_node else ""
            title = (
                title_node.get_text(" ", strip=True)
                if title_node
                else link.get_text(" ", strip=True)
            )
            self.toc_entry(ctx, number=number, title=title, target=target, level=1, strong=False)
        self.builder.gap(theme.paragraph_space * 1.5, ctx)
