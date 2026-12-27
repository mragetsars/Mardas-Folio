"""Lay the renderer's semantic HTML out as a vertical list of boxes.

The Markdown pipeline already resolves everything about meaning: numbering,
cross-references, citations, direction profiles and syntax tokens arrive as HTML
elements and classes. This module decides only how they look, using the canonical
template's :class:`Theme`, and produces the boxes that :mod:`flow` breaks into pages.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field, replace
from typing import Any

from bs4 import BeautifulSoup
from bs4.element import Tag

from .canvas import Color, Page, mix
from .code_layout import layout_code_lines, read_code_block
from .contents_blocks import ContentsLayout
from .figure_blocks import FigureLayout
from .flow import Box, Frame, Gap, Item, PageBreak
from .footnote_blocks import FootnoteLayout
from .formula_blocks import FormulaLayout
from .html_nodes import classes as _classes
from .html_nodes import is_text as _is_text
from .images import Image
from .layout_primitives import (
    _BLOCKS,
    _SKIP,
    FSI,
    LRI,
    PDI,
    RLI,
    Checkbox,
    Ctx,
    Disclosure,
    ImageObject,
    Inline,
    Spacer,
    _line_drawer,
    first_strong,
)
from .layout_primitives import PERSIAN_DIGITS as PERSIAN_DIGITS
from .layout_primitives import LineObject as LineObject
from .list_blocks import ListLayout
from .paragraph import Anchor, Composer, InlineObject, TextStyle
from .svg import SvgDrawing
from .table_blocks import TableLayout
from .theme import Theme, callout_style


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
    def queue_destination(self, name: str) -> None:
        self._pending.append(name)

    def mark(self) -> int:
        return len(self.items)

    def emitted(self, start: int = 0) -> Iterable[Item]:
        for index in range(start, len(self.items)):
            yield self.items[index]

    def previous_items(self) -> Iterable[Item]:
        return reversed(self.items)

    def cached_image(
        self, key: str, load: Callable[[], Image | SvgDrawing | None]
    ) -> Image | SvgDrawing | None:
        if key not in self._images:
            self._images[key] = load()
        return self._images[key]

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
            if isinstance(child, Tag) and (child.name in _BLOCKS or self.block_like(child)):
                self.flush_inline(inline, ctx)
                inline = Inline()
                self.block(child, ctx)
            elif isinstance(child, Tag):
                self.inline(child, ctx.style, inline, ctx)
            elif _is_text(child):
                inline.text(str(child), ctx.style)
        self.flush_inline(inline, ctx)

    def block_like(self, node: Tag) -> bool:
        classes = _classes(node)
        if node.name == "img":
            return True
        if node.name == "svg":
            return True
        return node.name == "span" and "math" in classes and "display" in classes

    def flush_inline(self, inline: Inline, ctx: Ctx) -> None:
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
            ListLayout(self).list(node, ctx)
        elif name == "li":
            ListLayout(self).list_item(node, ctx, "•", 0)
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
            TableLayout(self).table(node, ctx)
        elif name == "figure":
            FigureLayout(self).figure(node, ctx, classes)
        elif name == "hr":
            self.rule(ctx)
        elif name == "details":
            self.details(node, ctx)
        elif name == "img":
            FigureLayout(self).image_block(node, ctx)
        elif name == "svg":
            FigureLayout(self).svg_block(node, ctx)
        elif name in ("div", "span") and "math" in classes and "display" in classes:
            FormulaLayout(self).display_math(node.get_text(), ctx)
        elif name == "div" and "codehilite" in classes:
            self.code(node, ctx)
        elif name == "nav" and "md2pdf-reference-list" in classes:
            ContentsLayout(self).reference_list(node, ctx)
        elif name == "section" and "footnotes" in classes:
            FootnoteLayout(self).footnotes(node, ctx)
        elif name == "dl":
            ListLayout(self).definitions(node, ctx)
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
            self.flush_inline(inline, ctx)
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
        kind = callout_style(classes)
        pad = theme.size * 0.75
        rtl = ctx.direction == "rtl"
        if kind is not None:
            color, fill, stroke = theme.callout_colors(kind)
            frame = Frame(
                ctx.x,
                ctx.width,
                fill=fill,
                stroke=stroke,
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
                    if child.name in _BLOCKS or self.block_like(child):
                        self.block(child, inner)
                    else:
                        inline = Inline()
                        self.inline(child, inner.style, inline, inner)
                        self.flush_inline(inline, inner)
                elif _is_text(child) and str(child).strip():
                    inline = Inline()
                    inline.text(str(child), inner.style)
                    self.flush_inline(inline, inner)

        self.framed(ctx, frame, build, inset=theme.size * 0.9)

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

    # Code ----------------------------------------------------------------------
    def code(self, node: Tag, ctx: Ctx, *, label: str = "") -> None:
        theme = self.theme
        code = read_code_block(node)
        if code is None:
            self.blocks(node, ctx)
            return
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
            for box in layout_code_lines(
                code, inner, composer=self.composer, theme=theme, style=style, pad=pad
            ):
                self.push(box)

        self.framed(
            ctx,
            frame,
            build,
            inset=pad,
            before=theme.paragraph_space * 1.1,
            top_pad=header_pad if label else None,
        )

    def table_widths(self, node: Tag) -> list[float]:
        """The text width of each of a table's columns, the cell padding left out, when the
        table spans the text block: another edition sizes its columns as this layout does."""
        return TableLayout(self).table_widths(node)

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

    def load(self, src: str) -> Image | SvgDrawing | None:
        return FigureLayout(self).load(src)

    def svg_drawing(self, svg: Tag) -> SvgDrawing:
        return FigureLayout(self).svg_drawing(svg)

    def formula(self, source: str, style: TextStyle, *, display: bool) -> InlineObject:
        return FormulaLayout(self).formula(source, style, display=display)

    def contents(
        self, entries: Iterable[tuple[int, str, str, str]], label: str, depth: int
    ) -> None:
        return ContentsLayout(self).contents(entries, label, depth)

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
            width, height = FigureLayout(self).image_size(node, image, ctx)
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
