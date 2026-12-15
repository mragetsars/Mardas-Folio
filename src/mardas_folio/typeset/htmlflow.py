"""Lay the renderer's semantic HTML out as a vertical list of boxes.

The Markdown pipeline already resolves everything about meaning: numbering,
cross-references, citations, direction profiles and syntax tokens arrive as HTML
elements and classes. This module decides only how they look, using the canonical
template's :class:`Theme`, and produces the boxes that :mod:`flow` breaks into pages.
"""

from __future__ import annotations

import base64
import hashlib
import re
import urllib.parse
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field, replace
from typing import Any

from bs4 import BeautifulSoup
from bs4.element import (
    Comment,
    Declaration,
    Doctype,
    NavigableString,
    ProcessingInstruction,
    Tag,
)

from . import bidi
from .canvas import Color, Page, mix
from .flow import Box, Frame, Gap, Item, PageBreak
from .images import Image, ImageError, load_image
from .mathlayout import MathFormula, MBox, typeset
from .mathparse import MathSyntaxError
from .paragraph import Anchor, Composer, InlineObject, Line, TextStyle
from .svg import SvgDrawing, parse_color
from .theme import Theme, diagram_colors

LRI, RLI, FSI, PDI = "⁦", "⁧", "⁨", "⁩"
PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
_WHITESPACE = re.compile(r"[ \t\n\r\f]+")
_SKIP = frozenset(
    {
        "script",
        "style",
        "template",
        "noscript",
        "head",
        "title",
        "meta",
        "link",
        "button",
        "select",
        "textarea",
        "iframe",
        "object",
        "embed",
        "audio",
        "video",
        "canvas",
    }
)
_BLOCKS = frozenset(
    {
        "p",
        "div",
        "section",
        "article",
        "main",
        "nav",
        "header",
        "footer",
        "aside",
        "address",
        "center",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "blockquote",
        "pre",
        "table",
        "figure",
        "figcaption",
        "hr",
        "details",
        "summary",
        "form",
        "fieldset",
        "hgroup",
    }
)
_CALLOUTS = {
    "note": ("#0969da", "#58a6ff"),
    "tip": ("#1a7f37", "#3fb950"),
    "important": ("#8250df", "#a371f7"),
    "warning": ("#9a6700", "#d29922"),
    "caution": ("#cf222e", "#f85149"),
}
_BULLETS = ("•", "◦", "▪")
# A table cell's padding on either side, in body sizes, and the leading of its lines.
_CELL_PAD_X = 0.65
_CELL_LEADING = 1.45


def _is_text(node: Any) -> bool:
    return isinstance(node, NavigableString) and not isinstance(
        node, (Comment, Declaration, Doctype, ProcessingInstruction)
    )


def _classes(node: Tag) -> list[str]:
    value = node.get("class")
    if isinstance(value, str):
        return value.split()
    return list(value or ())


def first_strong(text: str) -> str | None:
    for char in text:
        kind = bidi.bidi_class(char)
        if kind == "L":
            return "ltr"
        if kind in ("R", "AL"):
            return "rtl"
    return None


@dataclass(frozen=True, slots=True)
class Ctx:
    """Where and how a block is laid out."""

    x: float
    width: float
    direction: str
    style: TextStyle
    frames: tuple[Frame, ...] = ()
    align: str = "justify"
    leading: float = 1.6
    tight: bool = False


@dataclass(slots=True)
class LineObject:
    """A composed line used as an inline object (math fallbacks, SVG labels)."""

    line: Line
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.line.width
        self.ascent = self.line.ascent
        self.descent = self.line.descent

    def draw(self, page: Page, x: float, baseline: float) -> None:
        self.line.draw(page, x - self.line.offset, baseline - self.line.ascent)


@dataclass(slots=True)
class ImageObject:
    image: Image | SvgDrawing
    width: float
    height: float
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.ascent = self.height
        self.descent = 0.0

    def draw(self, page: Page, x: float, baseline: float) -> None:
        if isinstance(self.image, SvgDrawing):
            self.image.draw(page, x, baseline - self.height, self.width)
        else:
            page.image(self.image, x, baseline - self.height, self.width, self.height)


@dataclass(slots=True)
class Checkbox:
    size: float
    checked: bool
    stroke: Color
    fill: Color
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.size * 1.35
        self.ascent = self.size * 0.78
        self.descent = self.size * 0.08

    def draw(self, page: Page, x: float, baseline: float) -> None:
        side = self.size * 0.78
        top = baseline - side + self.size * 0.04
        if self.checked:
            page.rect(x, top, side, side, fill=self.fill, radius=side * 0.22)
            page.path(
                [
                    ("M", x + side * 0.24, top + side * 0.52),
                    ("L", x + side * 0.43, top + side * 0.72),
                    ("L", x + side * 0.78, top + side * 0.3),
                ],
                stroke=(1.0, 1.0, 1.0),
                line_width=side * 0.13,
                join=1,
                cap=1,
            )
        else:
            page.rect(x, top, side, side, stroke=self.stroke, line_width=0.7, radius=side * 0.22)


@dataclass(slots=True)
class Spacer:
    """Fixed horizontal space inside a styled run, such as the padding of inline code."""

    width: float
    ascent: float = 0.0
    descent: float = 0.0

    def draw(self, page: Page, x: float, baseline: float) -> None:
        return None


@dataclass(slots=True)
class Disclosure:
    """The open-state triangle in front of a summary."""

    size: float
    color: Color
    width: float = 0.0
    ascent: float = 0.0
    descent: float = 0.0

    def __post_init__(self) -> None:
        self.width = self.size * 0.95
        self.ascent = self.size * 0.62

    def draw(self, page: Page, x: float, baseline: float) -> None:
        side = self.size * 0.52
        top = baseline - self.size * 0.5
        page.path(
            [("M", x, top), ("L", x + side, top), ("L", x + side / 2, top + side * 0.8), ("Z",)],
            fill=self.color,
        )


class Inline:
    """Collects styled inline content with HTML white-space collapsing."""

    def __init__(self, preserve: bool = False) -> None:
        self.parts: list[tuple[Any, TextStyle]] = []
        self.space = True
        self.preserve = preserve
        self.names: list[str] = []

    def text(self, value: str, style: TextStyle) -> None:
        if not value:
            return
        if not self.preserve:
            value = _WHITESPACE.sub(" ", value)
            if self.space and value.startswith(" "):
                value = value[1:]
            if not value:
                return
            self.space = value.endswith(" ")
        self.parts.append((value, style))

    def raw(self, value: str, style: TextStyle) -> None:
        self.parts.append((value, style))

    def obj(self, value: InlineObject, style: TextStyle) -> None:
        self.parts.append((value, style))
        if isinstance(value, Anchor):
            self.names.append(value.name)
        else:
            self.space = False

    def hard_break(self, style: TextStyle) -> None:
        self._trim()
        self.parts.append(("\n", style))
        self.space = True

    def _trim(self) -> None:
        for index in range(len(self.parts) - 1, -1, -1):
            value, style = self.parts[index]
            if isinstance(value, str):
                if value in (LRI, RLI, FSI, PDI):
                    continue
                if value.endswith(" "):
                    self.parts[index] = (value.rstrip(" "), style)
                return
            if not isinstance(value, Anchor):
                return

    def finish(self) -> list[tuple[Any, TextStyle]]:
        if not self.preserve:
            self._trim()
        return [
            (value, style)
            for value, style in self.parts
            if not (isinstance(value, str) and not value)
        ]

    def visible(self) -> bool:
        for value, _ in self.parts:
            if isinstance(value, str):
                if value.strip(" \n" + LRI + RLI + FSI + PDI):
                    return True
            elif not isinstance(value, Anchor):
                return True
        return False

    def plain(self) -> str:
        return "".join(value for value, _ in self.parts if isinstance(value, str))


@dataclass
class LayoutBuilder:
    theme: Theme
    composer: Composer = field(default_factory=Composer)
    warnings: list[tuple[str, str]] = field(default_factory=list)
    items: list[Item] = field(default_factory=list)
    page_labels: dict[str, str] = field(default_factory=dict)
    h1_page_break: bool = False
    # Link appearance: the template's accent unless a template sets its own.
    link_color: Color | None = None
    link_underline: bool = False
    # Small areas such as Sheet cells: headings sit closer to their text, follow the area's
    # alignment, and pictures stay within ``image_limit`` points of height.
    compact_headings: bool = False
    heading_align: str | None = None
    image_limit: float | None = None
    _pending: list[str] = field(default_factory=list)
    _images: dict[str, Image | SvgDrawing | None] = field(default_factory=dict)
    _seen_h1: bool = False
    _callout_color: Color | None = None

    def __post_init__(self) -> None:
        self.math_face = self.composer.fonts.face(self.theme.math_family)[0]
        theme = self.theme
        self.body = TextStyle(
            theme.family,
            theme.rtl_family,
            theme.size,
            color=theme.ink,
            language=theme.lang or None,
        )

    # Entry points --------------------------------------------------------------
    def root(self) -> Ctx:
        theme = self.theme
        return Ctx(
            0.0, theme.content_width, theme.direction, self.body, (), theme.align, theme.leading
        )

    def html(self, markup: str, ctx: Ctx | None = None) -> None:
        if not markup or not markup.strip():
            return
        soup = BeautifulSoup(markup, "html.parser")
        self.blocks(soup, ctx or self.root())

    def warn(self, category: str, message: str) -> None:
        if (category, message) not in self.warnings:
            self.warnings.append((category, message))

    # Emission ------------------------------------------------------------------
    def push(self, box: Box) -> Box:
        if self._pending:
            box.names = (*box.names, *self._pending)
            box.dests = (*box.dests, *self._pending)
            self._pending.clear()
        self.items.append(box)
        return box

    def gap(self, height: float, ctx: Ctx) -> None:
        if height <= 0:
            return
        last = self.items[-1] if self.items else None
        if isinstance(last, Gap):
            last.height = max(last.height, height)
            return
        self.items.append(Gap(height, ctx.frames))

    def trim_gap(self) -> None:
        while self.items and isinstance(self.items[-1], Gap):
            self.items.pop()

    def page_break(self) -> None:
        self.trim_gap()
        if self.items and not isinstance(self.items[-1], PageBreak):
            self.items.append(PageBreak())

    def flush_names(self, ctx: Ctx) -> None:
        if self._pending:
            self.push(Box(0.0, frames=ctx.frames))

    def lines(
        self,
        content: list[tuple[Any, TextStyle]],
        ctx: Ctx,
        *,
        align: str | None = None,
        direction: str | None = None,
        leading: float | None = None,
        keep: bool = False,
        indent: float = 0.0,
        style: TextStyle | None = None,
        push: bool = True,
    ) -> list[Box]:
        paragraph = self.composer.compose(
            content,
            ctx.width,
            base_style=style or ctx.style,
            align=align or ctx.align,
            direction=direction or ctx.direction,
            line_height=leading or ctx.leading,
            indent=indent,
        )
        boxes: list[Box] = []
        for line in paragraph.lines:
            names = tuple(item.obj.name for item in line.items if isinstance(item.obj, Anchor))
            boxes.append(
                Box(
                    line.height,
                    draw=_line_drawer(line, ctx.x),
                    frames=ctx.frames,
                    names=names,
                    baseline=line.ascent,
                )
            )
        count = len(boxes)
        for index, box in enumerate(boxes):
            if keep or index == 0 or index == count - 2:
                box.keep = keep or count > 1
        if count and not keep:
            boxes[-1].keep = False
        if push:
            for box in boxes:
                self.push(box)
        return boxes

    # Direction -----------------------------------------------------------------
    def direction(self, node: Tag, ctx: Ctx) -> str:
        value = str(node.get("dir") or "").strip().lower()
        if value in ("rtl", "ltr"):
            return value
        if value == "auto":
            return first_strong(node.get_text()) or ctx.direction
        return ctx.direction

    # Blocks --------------------------------------------------------------------
    def blocks(self, node: Any, ctx: Ctx) -> None:
        inline = Inline()
        for child in list(node.children):
            if isinstance(child, Tag) and (child.name in _BLOCKS or self._block_like(child)):
                self._flush_inline(inline, ctx)
                inline = Inline()
                self.block(child, ctx)
            elif isinstance(child, Tag):
                self.inline(child, ctx.style, inline, ctx)
            elif _is_text(child):
                inline.text(str(child), ctx.style)
        self._flush_inline(inline, ctx)

    def _block_like(self, node: Tag) -> bool:
        classes = _classes(node)
        if node.name == "img":
            return True
        if node.name == "svg":
            return True
        return node.name == "span" and "math" in classes and "display" in classes

    def _flush_inline(self, inline: Inline, ctx: Ctx) -> None:
        if inline.visible():
            self.lines(inline.finish(), ctx)
            self.gap(0 if ctx.tight else self.theme.paragraph_space, ctx)
        elif inline.names:
            for value, _ in inline.parts:
                if isinstance(value, Anchor):
                    self._pending.append(value.name)

    def block(self, node: Tag, ctx: Ctx) -> None:
        name = node.name
        if name in _SKIP:
            return
        classes = _classes(node)
        identifier = node.get("id")
        if identifier and name not in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._pending.append(str(identifier))
        direction = self.direction(node, ctx)
        if direction != ctx.direction:
            ctx = replace(ctx, direction=direction)
        if "md2pdf-page-break" in classes:
            self.page_break()
            return
        if name == "p":
            self.paragraph(node, ctx)
        elif name in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.heading(node, int(name[1]), ctx)
        elif name in ("ul", "ol"):
            self.list(node, ctx)
        elif name == "li":
            self.list_item(node, ctx, "•", 0)
        elif name == "blockquote":
            self.quote(node, ctx, classes)
        elif name == "pre" and "folio-note" in classes:
            # Plain text preserves its lines but uses the publication's body typography.
            auto = node.get("dir") == "auto"
            for line in node.get_text().expandtabs(4).splitlines():
                direction = (first_strong(line) if auto else None) or ctx.direction
                self.lines([(line or "\u00a0", ctx.style)], ctx, direction=direction)
        elif name == "pre":
            self.code(node, ctx)
        elif name == "table":
            self.table(node, ctx)
        elif name == "figure":
            self.figure(node, ctx, classes)
        elif name == "hr":
            self.rule(ctx)
        elif name == "details":
            self.details(node, ctx)
        elif name == "img":
            self.image_block(node, ctx)
        elif name == "svg":
            self.svg_block(node, ctx)
        elif name in ("div", "span") and "math" in classes and "display" in classes:
            self.display_math(node.get_text(), ctx)
        elif name == "div" and "codehilite" in classes:
            self.code(node, ctx)
        elif name == "nav" and "md2pdf-reference-list" in classes:
            self.reference_list(node, ctx)
        elif name == "section" and "footnotes" in classes:
            self.footnotes(node, ctx)
        elif name == "dl":
            self.definitions(node, ctx)
        elif name in ("dt", "summary", "figcaption"):
            self.paragraph(node, replace(ctx, style=ctx.style.derive(weight=700)))
        elif name == "dd":
            indent = self.theme.size * 1.6
            self.blocks(node, self.indented(ctx, indent))
        elif "md2pdf-bibliography-entry" in classes:
            self.paragraph(node, replace(ctx, align="start"))
        else:
            self.blocks(node, ctx)

    def indented(self, ctx: Ctx, amount: float, end: float = 0.0) -> Ctx:
        if ctx.direction == "rtl":
            return replace(ctx, x=ctx.x + end, width=ctx.width - amount - end)
        return replace(ctx, x=ctx.x + amount, width=ctx.width - amount - end)

    def paragraph(self, node: Tag, ctx: Ctx, *, after: float | None = None) -> None:
        inline = Inline()
        self.inline_children(node, ctx.style, inline, ctx)
        if not inline.visible():
            self._flush_inline(inline, ctx)
            return
        align = ctx.align
        style_attr = str(node.get("style") or "")
        found = re.search(r"text-align\s*:\s*(left|right|center|justify|start|end)", style_attr)
        if found:
            align = found.group(1)
        elif node.get("align") in ("left", "right", "center", "justify"):
            align = str(node.get("align"))
        self.lines(inline.finish(), ctx, align=align)
        self.gap((0 if ctx.tight else self.theme.paragraph_space) if after is None else after, ctx)

    def heading(self, node: Tag, level: int, ctx: Ctx) -> None:
        theme = self.theme
        if level == 1 and self.h1_page_break and self._seen_h1:
            self.page_break()
        if level == 1:
            self._seen_h1 = True
        size = theme.heading_size(level)
        color = theme.muted if level == 6 else theme.heading
        style = ctx.style.derive(
            family=theme.heading_family,
            rtl_family=theme.heading_rtl_family,
            size=size,
            weight=700,
            color=color,
        )
        before = {1: 2.1, 2: 1.75, 3: 1.4, 4: 1.2}.get(level, 1.0) * theme.size
        if self.compact_headings:
            before = size * 0.6
        self.gap(before, ctx)
        identifier = node.get("id")
        if identifier:
            self._pending.append(str(identifier))
        inline = Inline()
        self.inline_children(node, style, inline, ctx)
        align = self.heading_align or "start"
        heading_ctx = replace(ctx, style=style, align=align, leading=1.3)
        # The square marker hangs at the start edge, so only start-aligned headings carry it.
        marker = level == 2 and align in ("start", "justify")
        if marker:
            heading_ctx = self.indented(heading_ctx, size * 0.62)
        boxes = self.lines(inline.finish(), heading_ctx, keep=True) if inline.visible() else []
        if not boxes:
            self.flush_names(ctx)
            return
        if marker:
            first = boxes[0]
            draw = first.draw
            side = size * 0.3
            rtl = ctx.direction == "rtl"
            x0 = ctx.x + (ctx.width - side if rtl else 0.0)
            top = first.baseline - size * 0.36 - side / 2
            accent = theme.accent

            def with_marker(page: Page, x: float, y: float, draw=draw) -> None:
                page.rect(x + x0, y + top, side, side, fill=accent, radius=side * 0.28)
                if draw is not None:
                    draw(page, x, y)

            first.draw = with_marker
        if level == 1 and not self.compact_headings:
            rule_space = theme.size * 0.55
            line_color = theme.line_strong
            x0, width = ctx.x, ctx.width

            def rule(page: Page, x: float, y: float) -> None:
                page.line(
                    x + x0,
                    y + rule_space * 0.6,
                    x + x0 + width,
                    y + rule_space * 0.6,
                    color=line_color,
                    width=0.9,
                )

            self.push(Box(rule_space, draw=rule, frames=ctx.frames, keep=True))
        if self.compact_headings:
            self.gap(size * 0.3, ctx)
        else:
            self.gap(theme.size * (0.55 if level <= 2 else 0.4), ctx)

    def rule(self, ctx: Ctx) -> None:
        height = self.theme.size * 1.6
        color = self.theme.line_strong
        x0, width = ctx.x, ctx.width

        def draw(page: Page, x: float, y: float) -> None:
            page.line(
                x + x0, y + height / 2, x + x0 + width, y + height / 2, color=color, width=0.75
            )

        self.push(Box(height, draw=draw, frames=ctx.frames))

    # Lists ---------------------------------------------------------------------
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
        persian = self.theme.lang.startswith("fa") and ctx.direction == "rtl"
        list_type = str(node.get("type") or "1")
        self.gap(self.theme.size * 0.35, ctx)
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
            self.gap(self.theme.size * (0.5 if loose else 0.22), ctx)
        self.gap(self.theme.paragraph_space, ctx)

    def list_item(self, li: Tag, ctx: Ctx, marker: str, depth: int) -> None:
        theme = self.theme
        identifier = li.get("id")
        if identifier:
            self._pending.append(str(identifier))
        direction = self.direction(li, ctx)
        ctx = replace(ctx, direction=direction)
        classes = _classes(li)
        task = "task-list-item" in classes
        checkbox = li.find("input", attrs={"type": "checkbox"}) if task else None
        marker_width = ctx.style.size * (1.55 if task else 1.45)
        child_ctx = self.indented(ctx, marker_width)
        start = len(self.items)
        inline = Inline()
        for child in list(li.children):
            if isinstance(child, Tag) and child is checkbox:
                continue
            if isinstance(child, Tag) and child.name in ("ul", "ol"):
                self._flush_inline(inline, child_ctx)
                inline = Inline()
                self.list(child, replace(child_ctx, tight=ctx.tight), depth + 1)
            elif isinstance(child, Tag) and (child.name in _BLOCKS or self._block_like(child)):
                self._flush_inline(inline, child_ctx)
                inline = Inline()
                self.block(child, child_ctx)
            elif isinstance(child, Tag):
                self.inline(child, ctx.style, inline, child_ctx)
            elif _is_text(child):
                inline.text(str(child), ctx.style)
        if inline.visible():
            self.lines(
                inline.finish(), replace(child_ctx, align="start" if ctx.tight else child_ctx.align)
            )
        elif not any(isinstance(item, Box) for item in self.items[start:]):
            self.push(Box(ctx.style.size * ctx.leading, frames=ctx.frames, baseline=ctx.style.size))
        self.trim_gap()
        first = next((item for item in self.items[start:] if isinstance(item, Box)), None)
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
            mark_line = self.composer.compose(
                [(obj, style)], 10000, base_style=style, line_height=1.0
            ).lines[0]
        else:
            mark_line = self.composer.compose(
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
                boxes_before = len(self.items)
                self.paragraph(
                    child,
                    replace(ctx, style=ctx.style.derive(weight=700)),
                    after=self.theme.size * 0.2,
                )
                for item in self.items[boxes_before:]:
                    if isinstance(item, Box):
                        item.keep = True
            elif isinstance(child, Tag) and child.name == "dd":
                self.blocks(child, self.indented(ctx, self.theme.size * 1.6))
            elif isinstance(child, Tag):
                self.block(child, ctx)

    # Containers ----------------------------------------------------------------
    def framed(
        self,
        ctx: Ctx,
        frame: Frame,
        build: Callable[[Ctx], None],
        *,
        inset: float,
        inset_end: float | None = None,
        before: float | None = None,
        after: float | None = None,
        top_pad: float | None = None,
    ) -> None:
        """Draw ``build``'s blocks inside ``frame``; ``top_pad`` replaces the padding above
        the first block only (a header band), never the padding of a continued page."""
        theme = self.theme
        self.gap(theme.paragraph_space * 1.2 if before is None else before, ctx)
        inner = replace(ctx, frames=(*ctx.frames, frame))
        inner = self.indented(inner, inset, inset if inset_end is None else inset_end)
        top = self.push(
            Box(frame.pad if top_pad is None else top_pad, frames=inner.frames, keep=True)
        )
        frame.first = top
        count = len(self.items)
        build(inner)
        self.trim_gap()
        if len(self.items) == count:
            self.items.pop()
            return
        frame.last = self.push(Box(frame.pad, frames=inner.frames))
        self.gap(theme.paragraph_space * 1.2 if after is None else after, ctx)

    def quote(self, node: Tag, ctx: Ctx, classes: list[str]) -> None:
        theme = self.theme
        kind = next(
            (name[8:] for name in classes if name.startswith("callout-") and name[8:] in _CALLOUTS),
            None,
        )
        pad = theme.size * 0.75
        rtl = ctx.direction == "rtl"
        if kind is not None:
            light, dark = _CALLOUTS[kind]
            color = parse_color(dark if theme.dark else light)[0] or theme.accent
            if kind == "note" or theme.monochrome:
                color = theme.accent
            frame = Frame(
                ctx.x,
                ctx.width,
                fill=mix(theme.background, color, 0.12 if theme.dark else 0.055),
                stroke=mix(theme.background, color, 0.35 if theme.dark else 0.25),
                line_width=0.6,
                radius=theme.size * 0.5,
                bar=color,
                bar_width=2.4,
                bar_side="right" if rtl else "left",
                pad=pad,
            )
            title_style = ctx.style.derive(color=color)
            body = replace(ctx, style=ctx.style, tight=False)
            self._callout_color = title_style.color
            self.framed(
                body,
                frame,
                lambda inner: self.blocks(node, inner),
                inset=pad + 2.4,
                inset_end=pad,
            )
            return
        frame = Frame(
            ctx.x,
            ctx.width,
            bar=theme.line_strong,
            bar_width=2.2,
            bar_side="right" if rtl else "left",
            radius=1.1,
            pad=theme.size * 0.15,
        )
        quote_ctx = replace(ctx, style=ctx.style.derive(color=mix(theme.ink, theme.muted, 0.45)))
        self.framed(
            quote_ctx,
            frame,
            lambda inner: self.blocks(node, inner),
            inset=theme.size * 1.1,
            inset_end=0.0,
        )

    def details(self, node: Tag, ctx: Ctx) -> None:
        theme = self.theme
        frame = Frame(
            ctx.x,
            ctx.width,
            fill=theme.panel,
            stroke=theme.line,
            line_width=0.6,
            radius=theme.size * 0.5,
            pad=theme.size * 0.7,
        )

        def build(inner: Ctx) -> None:
            summary = node.find("summary")
            if summary is not None:
                inline = Inline()
                strong = inner.style.derive(weight=700)
                inline.obj(Disclosure(strong.size, theme.accent), strong)
                self.inline_children(summary, strong, inline, inner)
                boxes = self.lines(inline.finish(), inner, align="start", keep=True)
                if boxes:
                    self.gap(theme.size * 0.4, inner)
            for child in node.children:
                if child is summary:
                    continue
                if isinstance(child, Tag):
                    if child.name in _BLOCKS or self._block_like(child):
                        self.block(child, inner)
                    else:
                        inline = Inline()
                        self.inline(child, inner.style, inline, inner)
                        self._flush_inline(inline, inner)
                elif _is_text(child) and str(child).strip():
                    inline = Inline()
                    inline.text(str(child), inner.style)
                    self._flush_inline(inline, inner)

        self.framed(ctx, frame, build, inset=theme.size * 0.9)

    def footnotes(self, node: Tag, ctx: Ctx) -> None:
        """Page-local notes go to the foot of the page that cites them; others are endnotes."""
        theme = self.theme
        local = "footnotes--local" in _classes(node)
        direction = self.direction(node, ctx)
        base = self.root() if local else ctx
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
                self.push(box)
            self.gap(theme.size * 0.25, ctx)

    def note_rule_box(self, ctx: Ctx) -> None:
        theme = self.theme
        self.gap(theme.size * 1.4, ctx)
        color = theme.line
        width = ctx.width * 0.3
        x0 = ctx.x + (ctx.width - width if ctx.direction == "rtl" else 0.0)

        def draw(page: Page, x: float, y: float) -> None:
            page.line(x + x0, y + 1, x + x0 + width, y + 1, color=color, width=0.6)

        self.push(Box(theme.size * 0.7, draw=draw, frames=ctx.frames, keep=True))

    def _citing_box(self, references: list[str]) -> Box | None:
        wanted = set(references)
        if not wanted:
            return None
        for item in reversed(self.items):
            if isinstance(item, Box) and wanted.intersection(item.names):
                return item
        return None

    def capture(self, build: Callable[[], None]) -> list[Box]:
        """Lay out into a separate list, as a footnote's body is, folding gaps into the box above."""
        saved_items, saved_pending = self.items, self._pending
        self.items, self._pending = [], []
        try:
            build()
            captured = self.items
        finally:
            self.items, self._pending = saved_items, saved_pending
        boxes: list[Box] = []
        pending = 0.0
        for item in captured:
            if isinstance(item, Gap):
                pending = max(pending, item.height) if boxes else 0.0
            elif isinstance(item, Box):
                if boxes and pending:
                    boxes[-1].height += pending
                pending = 0.0
                boxes.append(item)
        return boxes

    def footnote_item(self, li: Tag, ctx: Ctx, number: int) -> list[Box]:
        theme = self.theme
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
                    self.lines(inline.finish(), ctx)
                    self.gap(spacing, ctx)
                inline = Inline()
                fresh = False

            for index, child in enumerate(children):
                if isinstance(child, Tag) and child.name == "p":
                    if inline.visible() and not fresh:
                        flush()
                    self.inline_children(child, style, inline, ctx)
                    fresh = False
                elif isinstance(child, Tag) and (child.name in _BLOCKS or self._block_like(child)):
                    flush()
                    self.block(child, block_ctx)
                    self.gap(spacing, ctx)
                elif isinstance(child, Tag):
                    self.inline(child, style, inline, ctx)
                    fresh = False
                else:
                    inline.text(str(child), style)
                    fresh = False
                if index == last_text:
                    add_backrefs(inline)
            if last_text < 0:
                add_backrefs(inline)
            if inline.visible():
                self.lines(inline.finish(), ctx)

        boxes = self.capture(build)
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

    # Code ----------------------------------------------------------------------
    def code(self, node: Tag, ctx: Ctx, *, label: str = "") -> None:
        theme = self.theme
        pre = node if node.name == "pre" else node.find("pre")
        if not isinstance(pre, Tag):
            self.blocks(node, ctx)
            return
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
        lines = _code_lines(code_pre)
        style = TextStyle(
            theme.mono_family,
            theme.rtl_family,
            theme.code_size,
            color=theme.ink,
        )
        pad = theme.size * 0.8
        frame = Frame(
            ctx.x,
            ctx.width,
            fill=theme.code,
            stroke=theme.line,
            line_width=0.6,
            radius=theme.size * 0.5,
            pad=pad,
        )
        gutter = 0.0
        if numbers:
            digits = max(len(n) for n in numbers)
            gutter = theme.code_size * (0.62 * digits + 1.2)
        added = mix(theme.code, theme.muted if theme.monochrome else (0.1, 0.7, 0.3), 0.14)
        removed = mix(theme.code, theme.ink if theme.monochrome else (0.9, 0.2, 0.2), 0.14)
        highlight = mix(theme.code, theme.accent, 0.12)
        number_style = style.derive(color=theme.muted)

        # A titled block opens with a header band: the label centred in it, a hairline under it
        # and the code a full step below, so the title reads as the block's own heading.
        header_pad = theme.size * 0.5

        def build(inner: Ctx) -> None:
            ltr = replace(inner, direction="ltr", align="left", leading=1.5)
            if label:
                label_style = style.derive(
                    family=theme.family, size=theme.size * 0.68, weight=700, color=theme.muted
                )
                boxes = self.lines([(label.upper(), label_style)], ltr, leading=1.2, keep=True)
                rule_color = theme.line
                x0 = inner.x - pad
                width = inner.width + 2 * pad
                below = theme.size * 0.7

                def rule(page: Page, x: float, y: float) -> None:
                    page.line(
                        x + x0,
                        y + header_pad,
                        x + x0 + width,
                        y + header_pad,
                        color=rule_color,
                        width=0.5,
                    )

                if boxes:
                    self.push(Box(header_pad + below, draw=rule, frames=inner.frames, keep=True))
            text_ctx = replace(ltr, x=ltr.x + gutter, width=ltr.width - gutter)
            space = self._mono_space(style)
            count = len(lines)
            for number, (tokens, flag) in enumerate(lines):
                content: list[tuple[Any, TextStyle]] = []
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
                    color, bold, italic = (
                        theme.token_style(token) if token else (None, False, False)
                    )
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
                indent = min(indent, text_ctx.width * 0.6)
                hang = 2 * space
                paragraph = self.composer.compose(
                    content or [("", style)],
                    text_ctx.width - indent,
                    base_style=style,
                    align="left",
                    direction="ltr",
                    line_height=1.5,
                )
                if len(paragraph.lines) > 1:
                    paragraph = self.composer.compose(
                        content,
                        text_ctx.width - indent - hang,
                        base_style=style,
                        align="left",
                        direction="ltr",
                        line_height=1.5,
                    )
                background = {"added": added, "removed": removed, "hll": highlight}.get(flag)
                label_text = numbers[number] if number < len(numbers) else ""
                for index, line in enumerate(paragraph.lines):
                    keep = count <= 14 or number < 1 or number >= count - 2
                    self.push(
                        Box(
                            line.height,
                            draw=_code_line_drawer(
                                line,
                                text_ctx.x + indent + (hang if index else 0.0),
                                inner.x - pad,
                                inner.width + 2 * pad,
                                background,
                                label_text if index == 0 else "",
                                number_style,
                                inner.x,
                                gutter,
                                self.composer,
                            ),
                            frames=inner.frames,
                            keep=keep
                            and not (number == count - 1 and index == len(paragraph.lines) - 1),
                            baseline=line.ascent,
                        )
                    )

        self.framed(
            ctx,
            frame,
            build,
            inset=pad,
            before=theme.paragraph_space * 1.1,
            top_pad=header_pad if label else None,
        )

    def _mono_space(self, style: TextStyle) -> float:
        face, _ = self.composer.face_for(style.family, style.weight, False)
        return face.space_advance * style.size / face.upem

    # Tables --------------------------------------------------------------------
    def table(self, node: Tag, ctx: Ctx) -> None:
        theme = self.theme
        direction = self.direction(node, ctx)
        rtl = direction == "rtl"
        caption = node.find("caption")
        if caption is not None:
            self.caption(caption, ctx, before=True)
        header_rows, rows = _table_rows(node)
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
                cell_dir = self.direction(cell, replace(ctx, direction=direction))
                align = _cell_align(cell, cell_dir)
                style = cell_style.derive(weight=700 if header or cell.name == "th" else 400)
                paragraph = self.composer.compose(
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
                draw=_row_drawer(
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
        self.gap(theme.paragraph_space * 1.1, ctx)
        for box in boxes:
            self.push(box)
        frame.first = boxes[0]
        frame.last = boxes[-1]
        if len(boxes) <= 3:
            for box in boxes[:-1]:
                box.keep = True
        self.gap(theme.paragraph_space * 1.1, ctx)

    def _table_columns(
        self, rows: list[Tag], header_count: int, cell_style: TextStyle, ctx: Ctx
    ) -> tuple[list[list[tuple[Tag, int]]], list[list[list[tuple[Any, TextStyle]]]], list[float]]:
        """Each row's cells with their spans, each cell's inline content, and the width of
        each column: its content's narrowest and widest settings shared out across the measure."""
        pad_x = self.theme.size * _CELL_PAD_X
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
                    measured = self.composer.compose(
                        content or [("", style)], 1e6, base_style=style, line_height=_CELL_LEADING
                    )
                    mins[column] = max(mins[column], measured.min_width + 2 * pad_x)
                    maxs[column] = max(maxs[column], measured.max_width + 2 * pad_x)
                column += span
            contents.append(row_contents)
        return grid, contents, _column_widths(mins, maxs, ctx.width)

    def table_widths(self, node: Tag) -> list[float]:
        """The text width of each of a table's columns, the cell padding left out, when the
        table spans the text block: another edition sizes its columns as this layout does."""
        header_rows, rows = _table_rows(node)
        ctx = self.root()
        ctx = replace(ctx, direction=self.direction(node, ctx))
        cell_style = ctx.style.derive(size=round(self.theme.size * 0.9, 2))
        widths = self._table_columns(rows, len(header_rows), cell_style, ctx)[2]
        return [width - 2 * self.theme.size * _CELL_PAD_X for width in widths]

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
                            style.derive(color=self.theme.accent),
                        )
                        self.inline_children(li, style, inline, ctx)
                else:
                    self._cell_inline(child, style, inline, ctx)
            elif isinstance(child, Tag):
                self.inline(child, style, inline, ctx)
            elif _is_text(child):
                inline.text(str(child), style)

    def caption(self, node: Tag, ctx: Ctx, *, before: bool) -> None:
        theme = self.theme
        inline = Inline()
        style = ctx.style.derive(size=theme.small_size, color=theme.muted)
        self.inline_children(node, style, inline, ctx)
        if not inline.visible():
            return
        if not before:
            self.gap(theme.size * 0.45, ctx)
        self.lines(inline.finish(), ctx, align="center", leading=1.4, keep=before, style=style)
        if before:
            self.gap(theme.size * 0.4, ctx)

    # Figures -------------------------------------------------------------------
    def figure(self, node: Tag, ctx: Ctx, classes: list[str]) -> None:
        theme = self.theme
        children = [child for child in node.children if isinstance(child, Tag)]
        captions = [child for child in children if child.name == "figcaption"]
        content = [child for child in children if child.name != "figcaption"]
        leading_caption = (
            captions[0] if captions and children and children[0] is captions[0] else None
        )
        trailing = [caption for caption in captions if caption is not leading_caption]
        if "code-block" in classes:
            label = leading_caption.get_text(" ", strip=True) if leading_caption is not None else ""
            target = next(
                (child for child in content if child.name in ("div", "pre", "table")), None
            )
            if target is not None:
                self.code(target, ctx, label=label)
            for caption in trailing:
                self.caption(caption, ctx, before=False)
            return
        if "md2pdf-equation" in classes:
            math = node.find(class_="math")
            number = node.find(class_="md2pdf-equation-number")
            if math is not None:
                self.display_math(
                    math.get_text(), ctx, number=number.get_text(strip=True) if number else ""
                )
            return
        if "mermaid-diagram" in classes:
            svg = node.find("svg")
            if svg is None:
                self.blocks(node, ctx)
                return
            limit = (
                108
                if "mermaid-diagram--wide" in classes
                else 165
                if "mermaid-diagram--tall" in classes
                else 185
            )
            # A diagram stands on the page like a figure: no panel around it, drawn at one
            # scale (a diagram unit is a CSS pixel) so every diagram's labels share a size, and
            # its caption, when the author gave one, under it.
            self.gap(theme.paragraph_space * 1.2, ctx)
            self.svg_block(svg, ctx, max_height=limit * 72 / 25.4, gap=False, unit=0.75)
            for caption in [*([leading_caption] if leading_caption is not None else []), *trailing]:
                self.caption(caption, ctx, before=False)
            self.gap(theme.paragraph_space * 1.2, ctx)
            return
        self.gap(theme.paragraph_space * 1.2, ctx)
        if leading_caption is not None:
            self.caption(leading_caption, ctx, before=True)
        for child in content:
            lone_image = (
                child.find("img")
                if child.name == "p"
                and len([c for c in child.children if isinstance(c, Tag)]) == 1
                and not child.get_text(strip=True)
                else None
            )
            if child.name == "img":
                self.image_block(child, ctx, gap=False, keep=bool(trailing))
            elif child.name == "svg":
                self.svg_block(child, ctx, gap=False)
            elif isinstance(lone_image, Tag):
                self.image_block(lone_image, ctx, gap=False, keep=bool(trailing))
            else:
                self.block(child, ctx)
        for caption in trailing:
            self.caption(caption, ctx, before=False)
        self.gap(theme.paragraph_space * 1.2, ctx)

    def load(self, src: str) -> Image | SvgDrawing | None:
        key = hashlib.sha1(src.encode("utf-8", "replace")).hexdigest()
        if key in self._images:
            return self._images[key]
        result: Image | SvgDrawing | None = None
        if src.startswith("data:") and "," in src:
            header, payload = src.split(",", 1)
            try:
                data = (
                    base64.b64decode(payload)
                    if ";base64" in header
                    else urllib.parse.unquote_to_bytes(payload)
                )
            except ValueError:
                data = b""
            if "svg" in header:
                soup = BeautifulSoup(data.decode("utf-8", "replace"), "html.parser")
                svg = soup.find("svg")
                if svg is not None:
                    result = self.svg_drawing(svg)
            elif data:
                try:
                    result = load_image(data)
                except ImageError as exc:
                    mime = header[5:].split(";", 1)[0]
                    self.warn("image", f"An embedded {mime or 'image'} was left out: {exc}")
        else:
            self.warn("image", "An image that is not embedded in the document was left out.")
        self._images[key] = result
        return result

    def image_size(
        self, node: Tag, image: Image | SvgDrawing, ctx: Ctx, max_height: float | None = None
    ) -> tuple[float, float]:
        if isinstance(image, SvgDrawing):
            natural_w, natural_h = image.width, image.height
        else:
            natural_w, natural_h = image.width * 0.75, image.height * 0.75
        ratio = natural_h / natural_w if natural_w else 1.0
        width = natural_w
        style = str(node.get("style") or "")
        requested = node.get("width")
        found = re.search(r"(?:^|;)\s*width\s*:\s*([0-9.]+)\s*(px|%|pt|mm|em)?", style)
        if found:
            requested = found.group(1) + (found.group(2) or "px")
        if requested:
            text = str(requested).strip()
            number = re.match(r"([0-9.]+)\s*(px|%|pt|mm|em)?", text)
            if number:
                value = float(number.group(1))
                unit = number.group(2) or "px"
                width = {
                    "%": ctx.width * value / 100,
                    "pt": value,
                    "mm": value * 72 / 25.4,
                    "em": value * ctx.style.size,
                }.get(unit, value * 0.75)
        width = min(width, ctx.width)
        height = width * ratio
        limit = max_height or self.image_limit or self.theme.content_height * 0.82
        if height > limit:
            height = limit
            width = height / ratio if ratio else width
        return width, height

    def image_block(self, node: Tag, ctx: Ctx, *, gap: bool = True, keep: bool = False) -> None:
        theme = self.theme
        src = str(node.get("src") or "")
        image = self.load(src) if src else None
        if gap:
            self.gap(theme.paragraph_space * 1.2, ctx)
        if image is None:
            alt = str(node.get("alt") or "").strip()
            self.placeholder(alt or "Image", ctx)
            return
        width, height = self.image_size(node, image, ctx)
        x0 = ctx.x + (ctx.width - width) / 2

        def draw(page: Page, x: float, y: float) -> None:
            if isinstance(image, SvgDrawing):
                image.draw(page, x + x0, y, width)
            else:
                page.image(image, x + x0, y, width, height)

        self.push(Box(height, draw=draw, frames=ctx.frames, keep=keep))
        if gap:
            self.gap(theme.paragraph_space * 1.2, ctx)

    def placeholder(self, text: str, ctx: Ctx) -> None:
        theme = self.theme
        style = ctx.style.derive(size=theme.small_size, color=theme.muted, italic=True)
        frame = Frame(
            ctx.x, ctx.width, fill=theme.soft, stroke=theme.line, radius=4, pad=theme.size * 0.6
        )

        def build(inner: Ctx) -> None:
            self.lines([(text, style)], inner, align="center")

        self.framed(ctx, frame, build, inset=theme.size)

    def svg_drawing(self, svg: Tag) -> SvgDrawing:
        theme = self.theme
        colors = diagram_colors(theme)
        classes = {
            "md2pdf-mermaid-bg": {"fill": "none", "stroke": "none"},
            "md2pdf-mermaid-node-shape": {
                "fill": colors["node"],
                "stroke": colors["node_line"],
                "stroke-width": "1.2",
            },
            "md2pdf-mermaid-node-detail": {"fill": "none", "opacity": "0.66"},
            "md2pdf-mermaid-node-label": {
                "fill": colors["ink"],
                "font-size": "12",
                "font-weight": "400",
                "dominant-baseline": "middle",
                "stroke": "none",
            },
            "md2pdf-mermaid-edge": {
                "stroke": colors["edge"],
                "stroke-width": "1.3",
                "fill": "none",
                "stroke-linejoin": "round",
            },
            "md2pdf-mermaid-edge-dotted": {"stroke-dasharray": "4 3"},
            "md2pdf-mermaid-edge-thick": {"stroke-width": "2.4"},
            "md2pdf-mermaid-arrow-head": {"fill": colors["edge"], "stroke": "none"},
            "md2pdf-mermaid-edge-label-bg": {"fill": colors["label_fill"], "stroke": "none"},
            "md2pdf-mermaid-edge-label": {
                "fill": colors["muted"],
                "font-size": "11",
                "font-weight": "400",
                "stroke": "none",
            },
        }
        ink = colors["ink"]
        return SvgDrawing.from_element(
            svg,
            class_styles=classes,
            defaults={"fill": ink},
            text=self._svg_text,
        )

    def _svg_text(
        self, page: Page, text: str, x: float, y: float, style: dict[str, str], opacity: float
    ) -> float:
        theme = self.theme
        size = _float(style.get("font-size"), 16.0)
        weight_text = (style.get("font-weight") or "400").strip().lower()
        weight = (
            700
            if weight_text in ("bold", "bolder")
            or (weight_text.isdigit() and int(weight_text) >= 600)
            else 400
        )
        color, _ = parse_color(style.get("fill") or "#000000", theme.ink)
        if color is None:
            return 0.0
        text_style = TextStyle(
            theme.family,
            theme.rtl_family,
            size,
            weight=weight,
            italic=(style.get("font-style") or "") == "italic",
            color=color,
        )
        direction = (style.get("direction") or "").strip()
        line = self.composer.compose(
            [(text, text_style)],
            1e6,
            base_style=text_style,
            align="left",
            direction=direction if direction in ("ltr", "rtl") else None,
            line_height=1.0,
        ).lines[0]
        anchor = (style.get("text-anchor") or "start").strip()
        rtl = direction == "rtl"
        if anchor == "middle":
            left = x - line.width / 2
        elif (anchor == "end") != rtl:
            left = x - line.width
        else:
            left = x
        baseline = y
        dominant = (style.get("dominant-baseline") or "").strip()
        if dominant in ("middle", "central"):
            baseline = y + size * 0.35
        elif dominant in ("hanging", "text-before-edge"):
            baseline = y + size * 0.8
        line.draw(page, left - line.offset, baseline - line.ascent)
        return line.width

    def svg_block(
        self,
        node: Tag,
        ctx: Ctx,
        *,
        max_height: float | None = None,
        gap: bool = True,
        fill: bool = False,
        unit: float | None = None,
    ) -> None:
        theme = self.theme
        drawing = self.svg_drawing(node)
        width, height = self.image_size(node, drawing, ctx, max_height)
        if unit is not None and drawing.width > 0 and drawing.height > 0:
            # ``unit`` points per drawing unit, within the column and the height limit.
            width = min(drawing.width * unit, ctx.width)
            height = width * drawing.height / drawing.width
            limit = max_height or self.image_limit or theme.content_height * 0.82
            if height > limit:
                height = limit
                width = height * drawing.width / drawing.height
        elif fill and drawing.width > 0 and drawing.height > 0:
            width = ctx.width
            height = width * drawing.height / drawing.width
            limit = max_height or self.image_limit or theme.content_height * 0.82
            if height > limit:
                height = limit
                width = height * drawing.width / drawing.height
        if gap:
            self.gap(theme.paragraph_space * 1.2, ctx)
        x0 = ctx.x + (ctx.width - width) / 2

        def draw(page: Page, x: float, y: float) -> None:
            drawing.draw(page, x + x0, y, width)

        self.push(Box(height, draw=draw, frames=ctx.frames))
        if drawing.unsupported:
            self.warn(
                "svg",
                "A drawing uses SVG features the native renderer skips: "
                + ", ".join(sorted(drawing.unsupported)),
            )
        if gap:
            self.gap(theme.paragraph_space * 1.2, ctx)

    # Math ----------------------------------------------------------------------
    def _math_text(self, text: str, size: float, bold: bool, italic: bool, color: Color) -> MBox:
        style = self.body.derive(size=size, weight=700 if bold else 400, italic=italic, color=color)
        line = self.composer.compose(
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
            family=self.theme.mono_family, size=style.size * 0.9, color=self.theme.accent
        )
        line = self.composer.compose(
            [(source.strip(), fallback)], 1e6, base_style=fallback, line_height=1.0, align="left"
        ).lines[0]
        return LineObject(line)

    def formula(self, source: str, style: TextStyle, *, display: bool) -> InlineObject:
        if not self.theme.typeset_math:
            return self.tex_source(source, style)
        try:
            formula, unknown = typeset(
                source,
                face=self.math_face,
                size=style.size,
                display=display,
                color=style.color,
                text_box=self._math_text,
            )
        except (MathSyntaxError, RecursionError, IndexError, KeyError) as exc:
            self.warn(
                "math", f"A formula could not be typeset ({exc}); its TeX source is shown instead."
            )
            return self.tex_source(source, style)
        if unknown:
            self.warn(
                "math", "Unsupported TeX commands were shown as text: " + ", ".join(sorted(unknown))
            )
        return formula

    def display_math(self, source: str, ctx: Ctx, *, number: str = "") -> None:
        theme = self.theme
        style = ctx.style.derive(size=ctx.style.size * 1.02)
        formula = self.formula(source, style, display=True)
        number_line = None
        if not number and isinstance(formula, MathFormula) and formula.tag:
            number = f"({formula.tag})"
        if number:
            number_style = ctx.style.derive(color=theme.muted)
            number_line = self.composer.compose(
                [(number, number_style)], 1e6, base_style=number_style, line_height=1.0
            ).lines[0]
        reserve = (number_line.width + theme.size * 1.5) * 2 if number_line else 0.0
        available = ctx.width - reserve
        if formula.width > available and available > 0:
            factor = max(0.55, available / formula.width)
            formula = self.formula(source, style.derive(size=style.size * factor), display=True)
        self.gap(theme.size * 0.75, ctx)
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

        self.push(Box(height, draw=draw, frames=ctx.frames, baseline=baseline))
        self.gap(theme.size * 0.75, ctx)

    # Contents ------------------------------------------------------------------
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
        theme = self.theme
        indent = theme.size * 1.4 * max(0, level - 1)
        entry_ctx = self.indented(ctx, indent)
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
        paragraph = self.composer.compose(
            content,
            text_ctx.width,
            base_style=style,
            align="start",
            direction=entry_ctx.direction,
            line_height=1.45,
        )
        labels = self.page_labels
        number_style = style.derive(color=theme.muted, weight=400, link="#" + target)
        composer = self.composer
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

            self.push(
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
        theme = self.theme
        ctx = self.root()
        style = ctx.style.derive(
            family=theme.heading_family,
            rtl_family=theme.heading_rtl_family,
            size=theme.heading_size(2),
            weight=700,
            color=theme.heading,
        )
        self.lines(
            [(label, style)], replace(ctx, align="start"), keep=True, leading=1.3, style=style
        )
        self.gap(theme.size * 0.9, ctx)
        for level, title, identifier, number in entries:
            if level > depth or not identifier:
                continue
            if level == 1:
                self.gap(theme.size * 0.35, ctx)
            self.toc_entry(
                ctx,
                number=str(number or ""),
                title=_plain(title),
                target=str(identifier),
                level=level,
                strong=level == 1,
            )
        self.gap(theme.paragraph_space * 2, ctx)

    def reference_list(self, node: Tag, ctx: Ctx) -> None:
        theme = self.theme
        heading = node.find(["h1", "h2", "h3"])
        if heading is not None:
            self.heading(heading, 3, ctx)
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
        self.gap(theme.paragraph_space * 1.5, ctx)

    # Inline --------------------------------------------------------------------
    def inline_children(self, node: Tag, style: TextStyle, inline: Inline, ctx: Ctx) -> None:
        for child in list(node.children):
            if isinstance(child, Tag):
                self.inline(child, style, inline, ctx)
            elif _is_text(child):
                inline.text(str(child), style)

    def inline(self, node: Tag, style: TextStyle, inline: Inline, ctx: Ctx) -> None:
        name = node.name
        if name in _SKIP:
            return
        theme = self.theme
        classes = _classes(node)
        if "heading-anchor" in classes:
            return
        identifier = node.get("id")
        if identifier:
            inline.obj(Anchor(str(identifier)), style)
        if name == "br":
            inline.hard_break(style)
            return
        if name == "span" and "math" in classes:
            source = node.get_text()
            inline.obj(self.formula(source, style, display="display" in classes), style)
            return
        if name == "img":
            src = str(node.get("src") or "")
            image = self.load(src) if src else None
            if image is None:
                alt = str(node.get("alt") or "")
                if alt:
                    inline.text(alt, style.derive(italic=True, color=theme.muted))
                return
            width, height = self.image_size(node, image, ctx)
            if not node.get("width") and "width" not in str(node.get("style") or ""):
                height = min(height, style.size * 1.25)
                ratio = (image.width / image.height) if image.height else 1.0
                width = height * ratio
            inline.obj(ImageObject(image, width, height), style)
            return
        if name == "input":
            if str(node.get("type") or "").lower() == "checkbox":
                inline.obj(
                    Checkbox(
                        style.size, node.get("checked") is not None, theme.line_strong, theme.accent
                    ),
                    style,
                )
                inline.text(" ", style)
            return
        if name == "svg":
            drawing = self.svg_drawing(node)
            height = style.size * 1.1
            width = height * (drawing.width / drawing.height if drawing.height else 1.0)
            inline.obj(ImageObject(drawing, width, height), style)
            return
        changed = style
        if name in ("strong", "b"):
            changed = style.derive(weight=700)
        elif name in ("em", "i", "cite", "var", "dfn"):
            changed = style.derive(italic=not style.italic)
        elif name in ("code", "kbd", "samp", "tt"):
            changed = style.derive(
                family=theme.mono_family,
                size=round(style.size * 0.88, 2),
                background=theme.soft if name != "kbd" else theme.panel,
                border=theme.line if name != "kbd" else theme.line_strong,
                color=style.color
                if style.link
                else (mix(theme.ink, theme.accent, 0.25) if name == "code" else style.color),
            )
            pad = Spacer(changed.size * 0.3)
            inline.raw(LRI, changed)
            inline.obj(pad, changed)
            self.inline_children(node, changed, inline, ctx)
            inline.obj(pad, changed)
            inline.raw(PDI, changed)
            inline.space = False
            return
        elif name == "a":
            href = str(node.get("href") or "")
            if href and not href.lower().startswith(("javascript:", "vbscript:", "data:")):
                changed = style.derive(
                    link=href,
                    color=self.link_color or theme.accent,
                    underline=self.link_underline or style.underline,
                )
        elif name == "mark":
            changed = style.derive(background=theme.mark)
        elif name in ("del", "s", "strike"):
            changed = style.derive(strike=True)
        elif name in ("ins", "u"):
            changed = style.derive(underline=True)
        elif name == "small":
            changed = style.derive(size=style.size * 0.86)
        elif name in ("sup", "sub"):
            sup = name == "sup"
            changed = style.derive(
                size=style.size * 0.72,
                rise=style.rise + (style.size * 0.36 if sup else -style.size * 0.14),
            )
            if "footnote-ref" in classes:
                changed = changed.derive(weight=700, color=theme.accent)
        elif name == "q":
            inline.text("“", style)
            self.inline_children(node, style, inline, ctx)
            inline.text("”", style)
            return
        if "callout-title" in classes:
            color = getattr(self, "_callout_color", theme.accent)
            changed = changed.derive(color=color, weight=700)
            self.inline_children(node, changed, inline, ctx)
            inline.hard_break(style)
            return
        if "md2pdf-bib-title" in classes:
            changed = changed.derive(italic=True)
        isolate = {"ltr": LRI, "rtl": RLI, "auto": FSI}.get(str(node.get("dir") or "").lower())
        if name == "bdi" and isolate is None:
            isolate = FSI
        if isolate:
            inline.raw(isolate, changed)
        self.inline_children(node, changed, inline, ctx)
        if isolate:
            inline.raw(PDI, changed)


def _line_drawer(line: Line, dx: float) -> Callable[[Page, float, float], None]:
    def draw(page: Page, x: float, y: float) -> None:
        line.draw(page, x + dx, y)

    return draw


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


def _row_drawer(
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


def _table_rows(node: Tag) -> tuple[list[Tag], list[Tag]]:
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


def _column_widths(mins: list[float], maxs: list[float], available: float) -> list[float]:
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


def _cell_align(cell: Tag, direction: str) -> str:
    classes = " ".join(_classes(cell))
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


def _code_lines(pre: Tag) -> list[tuple[list[tuple[str, str]], str]]:
    """Split highlighted code into lines of (text, token class) with a line flag."""
    lines: list[tuple[list[tuple[str, str]], str]] = [([], "")]

    def walk(node: Any, token: str, flag: str) -> None:
        for child in node.children:
            if isinstance(child, Tag):
                classes = _classes(child)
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
            elif _is_text(child):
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


def _ordinal(number: int, kind: str) -> str:
    if kind in ("a", "A") and number > 0:
        letters = ""
        value = number
        while value > 0:
            value, remainder = divmod(value - 1, 26)
            letters = chr(97 + remainder) + letters
        return letters.upper() if kind == "A" else letters
    if kind in ("i", "I") and 0 < number < 4000:
        numerals = (
            (1000, "m"),
            (900, "cm"),
            (500, "d"),
            (400, "cd"),
            (100, "c"),
            (90, "xc"),
            (50, "l"),
            (40, "xl"),
            (10, "x"),
            (9, "ix"),
            (5, "v"),
            (4, "iv"),
            (1, "i"),
        )
        out = ""
        value = number
        for amount, symbol in numerals:
            while value >= amount:
                out += symbol
                value -= amount
        return out.upper() if kind == "I" else out
    return str(number)


def _int(value: Any, default: int) -> int:
    try:
        return int(str(value))
    except (TypeError, ValueError):
        return default


def _float(value: Any, default: float) -> float:
    match = re.match(r"\s*([-+]?[0-9.]+)", str(value or ""))
    return float(match.group(1)) if match else default


def _hex(color: Color) -> str:
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02x}" for c in color)


def _plain(text: str) -> str:
    if "<" in text:
        return BeautifulSoup(text, "html.parser").get_text(" ", strip=True)
    return text
