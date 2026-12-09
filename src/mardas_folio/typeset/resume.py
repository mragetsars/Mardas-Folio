"""The canonical résumé template, set by Folio's own typesetter.

Every résumé is set in this one design, after a classic LaTeX résumé: the name and the
role share a line above an accent rule, the contacts follow in a small size, section
titles take the accent, and entries step in twice, with hanging bullets. Skills sit in
columns sized to their content and dated records can run as a timeline. What users
change is semantic: the accent colour, light or dark paper, the typeface and a size
scale. Every distance is a multiple of that scale, so the page keeps its proportions
at any size and fitting a résumé on one page is a search over a single number.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, fields, is_dataclass, replace
from typing import Any

from bs4 import BeautifulSoup
from bs4.element import Tag

from .canvas import Color, Page, hex_color, mix
from .document import NativeDocument, _footer, _number, _watermark, theme_for
from .flow import Box, FlowPage, Item, draw_flow_page, paginate
from .fonts import library_for
from .htmlflow import Ctx, Inline, LayoutBuilder, _classes
from .images import Image
from .paragraph import Composer, Line, TextStyle
from .pdf import PdfWriter, ellipse_commands
from .svg import SvgDrawing
from .theme import FONT_ALIASES, FONT_SETS, Theme

# Reference metrics in points, as (size, line height). Persian is set in Vazirmatn, whose
# large x-height matches the Latin sizes at 93% of its nominal size.
_METRICS = {
    "ltr": {
        "body": (10.45, 13.7),
        "small": (9.55, 11.7),
        "name": (27.2, 31.0),
        "section": (14.0, 16.2),
        "entry": (11.55, 13.9),
        "subtitle": (10.2, 12.6),
    },
    "rtl": {
        "body": (10.75, 13.5),
        "small": (9.75, 12.1),
        "name": (27.2, 31.0),
        "section": (14.2, 17.0),
        "entry": (11.75, 14.3),
        "subtitle": (10.45, 13.05),
    },
}
_RTL_GLYPHS = 0.93
ACCENT = "#2a7b88"
TEXT = "#404040"
STRONG = "#262626"
LINK = "#467886"
MARGIN_PT = 36.0
FOOTER_MARGIN_PT = 54.0
PHOTO_PT = {"small": 40.0, "medium": 48.0, "large": 60.0}
# The size the scale is measured against: the export option's default body size.
BASE_SIZE_PT = 11.0
# One-page fitting never sets the smallest text (the contact line) below this.
MIN_TEXT_PT = 8.0
_FIT_STEPS = 7
_KAPPA = 0.5522847498


@dataclass(frozen=True, slots=True)
class Palette:
    text: Color
    strong: Color
    accent: Color
    link: Color
    muted: Color


def resume_palette(theme: Theme, options: Any) -> Palette:
    """The template's teal, a chosen accent colour, or the accent of a chosen palette.

    The export pipeline fills the palette in with the application default before layout,
    so only a palette other than that default counts as a choice here; an exact colour is
    the accent colour option.
    """
    from ..appearance import DEFAULT_PALETTE

    custom = str(getattr(options, "accent_color", "") or "").strip()
    palette = str(getattr(options, "palette", "") or "")
    if re.fullmatch(r"#?(?:[0-9a-fA-F]{3}){1,2}", custom):
        accent = hex_color(custom)
    elif palette and palette != DEFAULT_PALETTE:
        accent = theme.accent
    else:
        accent = hex_color(ACCENT)
    if theme.dark:
        accent = mix(accent, (1.0, 1.0, 1.0), 0.3)
        return Palette(theme.ink, theme.heading, accent, mix(accent, theme.ink, 0.3), theme.muted)
    link = hex_color(LINK) if accent == hex_color(ACCENT) else mix(accent, theme.muted, 0.35)
    return Palette(hex_color(TEXT), hex_color(STRONG), accent, link, theme.muted)


def resume_fonts(options: Any, direction: str) -> tuple[str, str]:
    """Caladea for Latin résumés and Vazirmatn for Persian ones, unless another face is chosen."""
    key = str(getattr(options, "body_font", "theme") or "theme").strip().lower()
    if key in ("theme", "default", ""):
        return FONT_SETS["vazirmatn" if direction == "rtl" else "caladea"]
    return FONT_SETS.get(FONT_ALIASES.get(key, key), FONT_SETS["caladea"])


def size_scale(options: Any) -> float:
    try:
        size = float(getattr(options, "body_size_pt", BASE_SIZE_PT) or BASE_SIZE_PT)
    except (TypeError, ValueError):
        size = BASE_SIZE_PT
    return min(1.6, max(0.7, size / BASE_SIZE_PT))


def _children(node: Tag) -> list[Tag]:
    return [child for child in node.children if isinstance(child, Tag)]


def _child(node: Tag | None, name: str, class_name: str = "") -> Tag | None:
    if node is None:
        return None
    for child in _children(node):
        if child.name == name and (not class_name or class_name in _classes(child)):
            return child
    return None


def _rounded(x: float, y: float, width: float, height: float, radius: float) -> list[tuple]:
    r = min(radius, width / 2, height / 2)
    k = r * _KAPPA
    right, bottom = x + width, y + height
    return [
        ("M", x + r, y),
        ("L", right - r, y),
        ("C", right - r + k, y, right, y + r - k, right, y + r),
        ("L", right, bottom - r),
        ("C", right, bottom - r + k, right - r + k, bottom, right - r, bottom),
        ("L", x + r, bottom),
        ("C", x + r - k, bottom, x, bottom - r + k, x, bottom - r),
        ("L", x, y + r),
        ("C", x, y + r - k, x + r - k, y, x + r, y),
        ("Z",),
    ]


@dataclass(frozen=True, slots=True)
class _Photo:
    image: Image | SvgDrawing
    size: float
    shape: str
    position: str

    def draw(self, page: Page, x: float, y: float, ring: Color, ring_width: float) -> None:
        size = self.size
        if self.shape == "circle":
            outline = ellipse_commands(x + size / 2, y + size / 2, size / 2, size / 2)
        else:
            outline = _rounded(x, y, size, size, size * 0.16 if self.shape == "rounded" else 0.0)
        image = self.image
        ratio = image.width / image.height if image.height else 1.0
        width, height = (size * ratio, size) if ratio >= 1 else (size, size / ratio)
        left, top = x - (width - size) / 2, y - (height - size) / 2
        page.save()
        page.clip_path(outline)
        if isinstance(image, SvgDrawing):
            image.draw(page, left, top, width)
        else:
            page.image(image, left, top, width, height)
        page.restore()
        page.path(outline, stroke=ring, line_width=ring_width)


class _Resume:
    """One layout pass of the résumé at one scale."""

    def __init__(
        self,
        theme: Theme,
        palette: Palette,
        scale: float,
        composer: Composer,
        images: dict[str, Image | SvgDrawing | None],
    ) -> None:
        self.k = scale
        self.rtl = theme.rtl
        self.palette = palette
        self.width = theme.content_width
        self.align = "right" if self.rtl else "left"
        metrics = _METRICS["rtl" if self.rtl else "ltr"]
        glyphs = _RTL_GLYPHS if self.rtl else 1.0
        language = theme.lang or None

        def style(
            key: str, weight: int = 400, color: Color = palette.text
        ) -> tuple[TextStyle, float]:
            size, lead = metrics[key]
            size *= glyphs
            text = TextStyle(
                theme.family,
                theme.rtl_family,
                round(size * scale, 3),
                weight=weight,
                color=color,
                language=language,
            )
            return text, lead / size

        self.body, self.body_lead = style("body")
        self.small, self.small_lead = style("small")
        self.name, self.name_lead = style("name", color=palette.accent)
        self.section_style, self.section_lead = style("section", 700, palette.accent)
        self.entry_style, self.entry_lead = style("entry", 700, palette.strong)
        self.subtitle, self.subtitle_lead = style("subtitle", 700, palette.strong)
        # A role too long to share the name's line takes its own, at the section size.
        self.role, self.role_lead = style("section", 400, palette.accent)
        self.strong = self.body.derive(weight=700, color=palette.strong)
        self.muted = self.body.derive(color=palette.muted)
        self.layout_name = "list"
        self.indent = 14.1 * scale
        self.indent2 = 28.2 * scale
        self.hang = 8.0 * scale
        body_theme = replace(
            theme,
            size=self.body.size,
            leading=self.body_lead,
            align=self.align,
            ink=palette.text,
            heading=palette.strong,
            accent=palette.accent,
        )
        self.builder = LayoutBuilder(
            body_theme, composer=composer, link_color=palette.link, link_underline=True
        )
        self.builder._images = images

    # Geometry --------------------------------------------------------------------
    def ctx(self, start: float = 0.0, width: float | None = None) -> Ctx:
        """A text column ``start`` points in from the résumé's start edge."""
        span = self.width - start if width is None else width
        x = self.width - start - span if self.rtl else start
        return Ctx(
            x, span, "rtl" if self.rtl else "ltr", self.body, (), self.align, self.body_lead, True
        )

    def x_of(self, start: float, width: float) -> float:
        return self.width - start - width if self.rtl else start

    # Text ------------------------------------------------------------------------
    def inline(self, node: Tag, style: TextStyle, ctx: Ctx) -> Inline:
        inline = Inline()
        self.builder.inline_children(node, style, inline, ctx)
        return inline

    def text(
        self,
        node: Tag,
        ctx: Ctx,
        style: TextStyle,
        lead: float,
        *,
        keep: bool = False,
        after: float = 0.0,
    ) -> list[Box]:
        builder = self.builder
        inline = self.inline(node, style, ctx)
        if not inline.visible():
            return []
        boxes = builder.lines(
            inline.finish(),
            ctx,
            align=self.align,
            direction=builder.direction(node, ctx),
            leading=lead,
            keep=keep,
            style=style,
        )
        builder.gap(after, ctx)
        return boxes

    def compose(self, node: Tag, style: TextStyle, lead: float, width: float) -> list[Line]:
        ctx = self.ctx(0.0, width)
        inline = self.inline(node, style, ctx)
        if not inline.visible():
            return []
        return self.builder.composer.compose(
            inline.finish(),
            width,
            base_style=style,
            align=self.align,
            direction=self.builder.direction(node, ctx),
            line_height=lead,
        ).lines

    def measure(self, node: Tag, style: TextStyle, lead: float) -> float:
        return max((line.width for line in self.compose(node, style, lead, 1e6)), default=0.0)

    # Document --------------------------------------------------------------------
    def layout(self, root: Tag) -> list[Item]:
        self.masthead(root)
        for child in _children(root):
            if child.name == "section":
                self.section(child)
            elif child.name not in ("header", "h1") and not {
                "folio-resume-role",
                "folio-resume-headline",
                "folio-resume-contacts",
            }.intersection(_classes(child)):
                self.builder.block(child, self.ctx())
        self.builder.trim_gap()
        return self.builder.items

    def masthead(self, root: Tag) -> None:
        header = _child(root, "header")
        holder = (_child(header, "div") or header) if header is not None else root
        photo = header.find("img") if header is not None else None
        self.name_row(
            _child(holder, "h1"),
            _child(holder, "p", "folio-resume-role"),
            self.photo(photo) if isinstance(photo, Tag) else None,
        )
        for child in _children(holder):
            if child.name == "p" and "folio-resume-headline" in _classes(child):
                self.text(child, self.ctx(), self.body, self.body_lead, keep=True)
        self.rule()
        contacts = _child(holder, "p", "folio-resume-contacts")
        if contacts is not None:
            self.text(contacts, self.ctx(), self.small, self.small_lead)

    def photo(self, node: Tag) -> _Photo | None:
        src = str(node.get("src") or "")
        image = self.builder.load(src) if src else None
        if image is None:
            return None
        size = PHOTO_PT.get(str(node.get("data-resume-photo-size") or ""), PHOTO_PT["medium"])
        shape = next(
            (
                name.removeprefix("folio-resume-photo-")
                for name in _classes(node)
                if name in ("folio-resume-photo-circle", "folio-resume-photo-rounded")
                or name == "folio-resume-photo-square"
            ),
            "circle",
        )
        position = "start" if node.get("data-resume-photo-position") == "start" else "end"
        return _Photo(image, size * self.k, shape, position)

    def name_lines(
        self, name: Tag | None, role: Tag | None, photo_size: float | None
    ) -> tuple[list[Line], list[Line], bool]:
        """The name's and the role's lines, and whether they share one line."""
        room = photo_size + 12 * self.k if photo_size is not None else 0.0
        available = self.width - room
        names = self.compose(name, self.name, self.name_lead, available) if name else []
        roles = self.compose(role, self.name, self.name_lead, available) if role else []
        together = (
            len(names) <= 1
            and len(roles) <= 1
            and sum(line.width for line in names + roles)
            + (self.name.size if names and roles else 0.0)
            <= available
        )
        if not together and role is not None:
            roles = self.compose(role, self.role, self.role_lead, available)
        return names, roles, together

    def name_row(self, name: Tag | None, role: Tag | None, photo: _Photo | None) -> None:
        """The name at the start edge and the role at the end, on one line when they fit."""
        room = photo.size + 12 * self.k if photo is not None else 0.0
        available = self.width - room
        names, roles, together = self.name_lines(
            name, role, photo.size if photo is not None else None
        )
        if not names and not roles and photo is None:
            return
        stack = names + roles
        if together:
            ascent = max((line.ascent for line in stack), default=0.0)
            text_height = max((line.height for line in stack), default=0.0)
        else:
            ascent = names[0].ascent if names else 0.0
            text_height = sum(line.height for line in stack)
        height = max(text_height, photo.size if photo is not None else 0.0)
        text_top = (height - text_height) / 2
        text_start = room if photo is not None and photo.position == "start" else 0.0
        area_x = self.x_of(text_start, available)
        photo_x = 0.0
        if photo is not None:
            photo_start = 0.0 if photo.position == "start" else self.width - photo.size
            photo_x = self.x_of(photo_start, photo.size)
        accent, ring = self.palette.accent, 0.85 * self.k
        rtl = self.rtl

        def draw(page: Page, x: float, y: float) -> None:
            if photo is not None:
                photo.draw(page, x + photo_x, y + (height - photo.size) / 2, accent, ring)
            if together:
                baseline = y + text_top + ascent
                for line, at_start in [(line, True) for line in names] + [
                    (line, False) for line in roles
                ]:
                    left_edge = at_start != rtl
                    left = area_x if left_edge else area_x + available - line.width
                    line.draw(page, x + left - line.offset, baseline - line.ascent)
                return
            top = y + text_top
            for line in stack:
                line.draw(page, x + area_x, top)
                top += line.height

        if name is not None and name.get("id"):
            self.builder._pending.append(str(name["id"]))
        self.builder.push(Box(height, draw=draw, keep=True, baseline=text_top + ascent))

    def rule(self) -> None:
        k = self.k
        weight = 1.25 * k
        color, width = self.palette.accent, self.width

        def draw(page: Page, x: float, y: float) -> None:
            middle = y + 5 * k + weight / 2
            page.line(x, middle, x + width, middle, color=color, width=weight)

        self.builder.push(Box(10 * k + weight, draw=draw, keep=True))

    # Sections --------------------------------------------------------------------
    def section(self, node: Tag) -> None:
        k = self.k
        builder = self.builder
        self.layout_name = next(
            (
                name.removeprefix("folio-resume-layout-")
                for name in _classes(node)
                if name.startswith("folio-resume-layout-")
            ),
            "list",
        )
        heading = _child(node, "h2")
        if heading is not None:
            builder.gap(6 * k, self.ctx())
            if heading.get("id"):
                builder._pending.append(str(heading["id"]))
            self.text(
                heading, self.ctx(), self.section_style, self.section_lead, keep=True, after=2.8 * k
            )
        group: list[Tag] = []
        for child in _children(node):
            if child is heading:
                continue
            classes = _classes(child)
            if "folio-resume-timeline" in classes:
                group.append(child)
                continue
            if group:
                self.timeline(group)
                group = []
            if "folio-resume-columns" in classes:
                self.columns(child)
            elif child.name == "ul" and "folio-resume-bullets" in classes:
                self.bullet_entries(child)
            elif "folio-resume-entry" in classes:
                self.entry(child)
            elif child.name == "p":
                self.text(child, self.ctx(self.indent), self.body, self.body_lead, after=2 * k)
            elif child.name in ("ul", "ol"):
                self.bullets(child, self.indent2)
                builder.gap(5 * k, self.ctx())
            else:
                builder.block(child, self.ctx(self.indent))
        if group:
            self.timeline(group)

    def entry(self, node: Tag) -> None:
        """A titled record: the title at the first step, everything under it at the second.

        The first detail line under a title is its bold subtitle; further detail lines (links,
        identifiers) are ordinary text. Compact sections set titles at the body size and
        stack records closely; tag sections run their keywords on one line.
        """
        k = self.k
        builder = self.builder
        compact = self.layout_name == "compact"
        title = _child(node, "h3")
        inner = self.indent2 if title is not None else self.indent
        start = len(builder.items)
        subtitle = title is not None
        for child in _children(node):
            classes = _classes(child)
            if child is title:
                style, lead = (
                    (self.strong, self.body_lead)
                    if compact
                    else (self.entry_style, self.entry_lead)
                )
                self.text(
                    child,
                    self.ctx(self.indent),
                    style,
                    lead,
                    keep=True,
                    after=(0.6 if compact else 1.2) * k,
                )
            elif "folio-resume-detail" in classes and subtitle:
                subtitle = False
                self.text(
                    child,
                    self.ctx(self.indent2),
                    self.subtitle,
                    self.subtitle_lead,
                    keep=True,
                    after=0.6 * k,
                )
            elif "folio-resume-detail" in classes:
                self.text(child, self.ctx(inner), self.body, self.body_lead, after=0.6 * k)
            elif "folio-resume-keywords" in classes:
                self.text(child, self.ctx(inner), self.muted, self.body_lead, after=1.5 * k)
            elif "folio-resume-skills" in classes and self.layout_name == "tags":
                self.tags(child, inner)
            elif child.name in ("ul", "ol"):
                self.bullets(child, self.indent2)
            elif child.name == "p":
                self.text(child, self.ctx(inner), self.body, self.body_lead, after=1.5 * k)
            else:
                builder.block(child, self.ctx(inner))
        # The title holds on to what follows it, but a page may break after any record.
        last = next(
            (item for item in reversed(builder.items[start:]) if isinstance(item, Box)), None
        )
        if last is not None:
            last.keep = False
        builder.gap((2 if compact else 5) * k, self.ctx())

    def tags(self, node: Tag, start: float) -> None:
        """Keywords on one line, separated by middle dots."""
        ctx = self.ctx(start)
        inline = Inline()
        for li in _children(node):
            if li.name != "li":
                continue
            if inline.visible():
                inline.text(" · ", self.body)
            self.builder.inline(li, self.body, inline, ctx)
        if inline.visible():
            self.builder.lines(
                inline.finish(), ctx, align=self.align, leading=self.body_lead, style=self.body
            )
            self.builder.gap(1.5 * self.k, ctx)

    def bullets(self, node: Tag, start: float, width: float | None = None) -> None:
        for li in _children(node):
            if li.name == "li":
                self.bullet(li, start, width)

    def bullet(self, li: Tag, start: float, width: float | None = None) -> None:
        span = None if width is None else width - self.hang
        boxes = self.text(li, self.ctx(start + self.hang, span), self.body, self.body_lead)
        if not boxes:
            return
        # A drawn dot rather than a glyph, so every typeface gets the same bullet.
        first = boxes[0]
        radius = self.body.size * 0.14
        center_x = self.x_of(start + radius, 0.0)
        center_y = first.baseline - self.body.size * 0.3
        color = self.palette.text
        draw = first.draw

        def with_mark(page: Page, x: float, y: float, draw=draw) -> None:
            page.path(ellipse_commands(x + center_x, y + center_y, radius, radius), fill=color)
            if draw is not None:
                draw(page, x, y)

        first.draw = with_mark

    def bullet_entries(self, node: Tag) -> None:
        for li in _children(node):
            if li.name != "li":
                continue
            if any(child.name in ("h3", "p", "ul", "ol", "div") for child in _children(li)):
                self.entry(li)
            else:
                self.bullet(li, self.indent2)
        self.builder.gap(5 * self.k, self.ctx())

    # Columns ---------------------------------------------------------------------
    def columns(self, node: Tag) -> None:
        cells = _children(node)
        if not cells:
            return
        try:
            count = int(str(node.get("data-resume-columns") or len(cells)))
        except ValueError:
            count = len(cells)
        count = max(1, min(count, len(cells), 4))
        for index in range(0, len(cells), count):
            self.column_row(cells[index : index + count])
        self.builder.gap(5 * self.k, self.ctx())

    def natural(self, cell: Tag) -> float:
        widest = 0.0
        for child in _children(cell):
            if child.name in ("ul", "ol"):
                for li in _children(child):
                    widest = max(widest, self.hang + self.measure(li, self.body, self.body_lead))
            elif child.name == "h3":
                widest = max(widest, self.measure(child, self.entry_style, self.entry_lead))
            else:
                widest = max(widest, self.measure(child, self.body, self.body_lead))
        return widest

    def column_widths(self, cells: list[Tag]) -> tuple[list[float], list[float]]:
        """Columns as wide as their content, sharing the spare width; equal columns that
        wrap when the content is wider than the line. Returns the widths and the steps
        from one column's start to the next."""
        available = self.width - self.indent2
        naturals = [self.natural(cell) for cell in cells]
        count = len(cells)
        gutter = 12 * self.k
        if sum(naturals) + gutter * (count - 1) <= available:
            spare = (available - sum(naturals)) / count
            widths = [width + spare for width in naturals]
            return widths, widths
        equal = (available - gutter * (count - 1)) / count
        return [equal] * count, [equal + gutter] * count

    def column_row(self, cells: list[Tag]) -> None:
        start = self.indent2
        widths, steps = self.column_widths(cells)
        columns: list[list[Box]] = []
        offset = start
        for cell, width, step in zip(cells, widths, steps, strict=True):
            columns.append(self.builder.capture(self._cell_builder(cell, offset, width)))
            offset += step
        height = max((sum(box.height for box in boxes) for boxes in columns), default=0.0)
        if height <= 0:
            return

        def draw(page: Page, x: float, y: float) -> None:
            for boxes in columns:
                top = y
                for box in boxes:
                    if box.draw is not None:
                        box.draw(page, x, top)
                    top += box.height

        self.builder.push(Box(height, draw=draw))

    def _cell_builder(self, cell: Tag, start: float, width: float) -> Callable[[], None]:
        def build() -> None:
            for child in _children(cell):
                if child.name in ("ul", "ol"):
                    self.bullets(child, start, width)
                elif child.name == "h3":
                    self.text(
                        child,
                        self.ctx(start, width),
                        self.entry_style,
                        self.entry_lead,
                        after=1.2 * self.k,
                    )
                elif "folio-resume-keywords" in _classes(child):
                    self.text(child, self.ctx(start, width), self.muted, self.body_lead)
                else:
                    self.text(child, self.ctx(start, width), self.body, self.body_lead)

        return build

    # Timeline --------------------------------------------------------------------
    def timeline(self, group: list[Tag]) -> None:
        """Dated records: the period, a dot on a connecting line, then the record."""
        k = self.k
        period_width = 104 * k
        dot_center = self.indent + period_width + 7.2 * k + 8 * k
        copy_start = self.indent + period_width + 7.2 * k + 16 * k + 8.2 * k
        last = len(group) - 1
        for index, node in enumerate(group):
            copy = _child(node, "div", "folio-resume-timeline-copy") or node
            boxes = self.builder.capture(self._copy_builder(copy, copy_start))
            if not boxes:
                continue
            period = _child(node, "p", "folio-resume-period")
            lines = (
                self.compose(period, self.small, self.small_lead, period_width) if period else []
            )
            self.builder.push(
                self._timeline_box(
                    boxes,
                    lines,
                    period_x=self.x_of(self.indent, period_width),
                    dot_x=self.width - dot_center if self.rtl else dot_center,
                    first=index == 0,
                    last=index == last,
                )
            )
        self.builder.gap(5 * k, self.ctx())

    def _copy_builder(self, copy: Tag, start: float) -> Callable[[], None]:
        def build() -> None:
            k = self.k
            for child in _children(copy):
                classes = _classes(child)
                if child.name == "h3":
                    self.text(
                        child,
                        self.ctx(start),
                        self.entry_style,
                        self.entry_lead,
                        keep=True,
                        after=1.2 * k,
                    )
                elif "folio-resume-detail" in classes:
                    self.text(child, self.ctx(start), self.body, self.body_lead, after=0.6 * k)
                elif "folio-resume-keywords" in classes:
                    self.text(child, self.ctx(start), self.muted, self.body_lead, after=1.5 * k)
                elif child.name in ("ul", "ol"):
                    self.bullets(child, start)
                elif child.name == "p":
                    self.text(child, self.ctx(start), self.body, self.body_lead, after=1.5 * k)
                else:
                    self.builder.block(child, self.ctx(start))

        return build

    def _timeline_box(
        self,
        boxes: list[Box],
        lines: list[Line],
        *,
        period_x: float,
        dot_x: float,
        first: bool,
        last: bool,
    ) -> Box:
        k = self.k
        title_baseline = boxes[0].baseline
        period_top = title_baseline - lines[0].ascent if lines else 0.0
        content = sum(box.height for box in boxes)
        period_bottom = period_top + sum(line.height for line in lines)
        height = max(content, period_bottom) + (0.0 if last else 8 * k)
        dot_y = title_baseline - self.entry_style.size * 0.32
        radius, stroke = 2.4 * k, 0.95 * k
        accent = self.palette.accent

        def draw(page: Page, x: float, y: float) -> None:
            cx = x + dot_x
            if not first:
                page.line(cx, y, cx, y + dot_y, color=accent, width=stroke)
            if not last:
                page.line(cx, y + dot_y, cx, y + height, color=accent, width=stroke)
            page.path(ellipse_commands(cx, y + dot_y, radius, radius), fill=accent)
            top = y + period_top
            for line in lines:
                line.draw(page, x + period_x, top)
                top += line.height
            top = y
            for box in boxes:
                if box.draw is not None:
                    box.draw(page, x, top)
                top += box.height

        return Box(height, draw=draw, baseline=title_baseline)


# Publication -------------------------------------------------------------------------
@dataclass(slots=True)
class ResumePlan:
    """A laid-out résumé: its pages, the scale they were set at and the fitting outcome."""

    theme: Theme
    layout: _Resume
    flows: list[FlowPage]
    fit: float
    base_pt: float
    smallest_pt: float
    records: list[tuple[str, str, str, dict[str, Any]]]
    show_footer: bool
    timings: dict[str, float]


def _field_default(options: Any, name: str) -> Any:
    if is_dataclass(options):
        for item in fields(options):
            if item.name == name:
                return item.default
    return None


def _template_theme(result: Any, options: Any, direction: str, lang: str) -> Theme:
    """The résumé page: the template's own margins unless the export sets others."""
    theme = theme_for(result, options, direction=direction, lang=lang)
    family, rtl_family = resume_fonts(options, theme.direction)

    def margin(name: str, current: float) -> float:
        value = getattr(options, name, None)
        return MARGIN_PT if value is None or value == _field_default(options, name) else current

    return replace(
        theme,
        family=family,
        rtl_family=rtl_family,
        heading_family=family,
        heading_rtl_family=rtl_family,
        margin_top=margin("margin_top", theme.margin_top),
        margin_bottom=margin("margin_bottom", theme.margin_bottom),
        margin_x=margin("margin_x", theme.margin_x),
    )


def _root(markup: str) -> Tag:
    soup = BeautifulSoup(markup or "", "html.parser")
    root = soup.find("div", class_="folio-resume")
    return root if isinstance(root, Tag) else soup


def resume_theme(result: Any, options: Any, *, direction: str, lang: str) -> Theme:
    """The page a résumé is set on, in the direction its own markup declares."""
    declared = str(_root(result.body_html).get("dir") or "").lower()
    return _template_theme(
        result, options, declared if declared in ("rtl", "ltr") else direction, lang
    )


def web_layout(result: Any, options: Any, *, direction: str, lang: str) -> dict[str, Any]:
    """The decisions the typesetter makes from measured text, for the web edition.

    A stylesheet cannot measure: whether the role fits on the name's line, and how wide
    each skill column is, are decided here with the PDF's own fonts and widths, so the web
    page arranges them as the PDF does.
    """
    root = _root(result.body_html)
    theme = resume_theme(result, options, direction=direction, lang=lang)
    layout = _Resume(
        theme,
        resume_palette(theme, options),
        size_scale(options),
        Composer(library_for(options)),
        {},
    )
    header = _child(root, "header")
    holder = (_child(header, "div") or header) if header is not None else root
    photo = header.find("img") if header is not None else None
    photo_size = (
        PHOTO_PT.get(str(photo.get("data-resume-photo-size") or ""), PHOTO_PT["medium"]) * layout.k
        if isinstance(photo, Tag)
        else None
    )
    _, roles, together = layout.name_lines(
        _child(holder, "h1"), _child(holder, "p", "folio-resume-role"), photo_size
    )
    columns: list[tuple[list[float], bool]] = []
    for node in root.find_all("div", class_="folio-resume-columns"):
        cells = _children(node)
        try:
            count = int(str(node.get("data-resume-columns") or len(cells)))
        except ValueError:
            count = len(cells)
        count = max(1, min(count, len(cells), 4))
        widths, steps = layout.column_widths(cells[:count]) if cells else ([], [])
        columns.append((widths, steps != widths))
    return {"role_inline": together or not roles, "columns": columns, "k": layout.k}


def plan_resume(result: Any, options: Any, *, direction: str, lang: str) -> ResumePlan:
    """Lay the résumé out, fitting it on one page when the résumé asks for that."""
    started = time.perf_counter()
    root = _root(result.body_html)
    declared = str(root.get("dir") or "").lower()
    theme = _template_theme(
        result, options, declared if declared in ("rtl", "ltr") else direction, lang
    )
    palette = resume_palette(theme, options)
    composer = Composer(library_for(options))
    images: dict[str, Image | SvgDrawing | None] = {}
    scale = size_scale(options)
    policy = str(getattr(result, "page_numbers", "") or "auto")
    footer_allowed = not getattr(options, "no_header_footer", False) and policy != "never"

    def attempt(fit: float, page_theme: Theme) -> tuple[_Resume, list[FlowPage]]:
        layout = _Resume(page_theme, palette, scale * fit, composer, images)
        return layout, paginate(layout.layout(root), page_theme.content_height)

    def with_footer(page_theme: Theme) -> Theme:
        return replace(page_theme, margin_bottom=max(page_theme.margin_bottom, FOOTER_MARGIN_PT))

    if footer_allowed and policy == "always":
        theme = with_footer(theme)
    fit = 1.0
    layout, flows = attempt(fit, theme)
    records: list[tuple[str, str, str, dict[str, Any]]] = []
    base_pt = layout.body.size
    smallest_at_one = layout.small.size
    if result.fit_single_page:
        fit, layout, flows = _fit_one_page(attempt, theme, layout, flows, smallest_at_one)
        details = {
            "scale": round(fit, 4),
            "font_pt": round(base_pt * fit, 2),
            "smallest_text_pt": round(smallest_at_one * fit, 2),
            "minimum_text_pt": MIN_TEXT_PT,
            "pages": len(flows),
        }
        if len(flows) > 1:
            message = (
                f"The résumé needs {len(flows)} pages even at the smallest readable text size "
                f"({MIN_TEXT_PT:g} pt). Hide a section or shorten entries to fit one page."
            )
            records.append(("resume-fit", "warning", message, details))
        elif fit < 1:
            message = f"The résumé was reduced to {details['font_pt']:g} pt to fit one page."
            records.append(("resume-fit", "passed", message, details))
        else:
            records.append(
                ("resume-fit", "passed", "The résumé already fits on one page.", details)
            )
    show_footer = footer_allowed and (policy == "always" or len(flows) > 1)
    if show_footer and theme.margin_bottom < FOOTER_MARGIN_PT:
        theme = with_footer(theme)
        layout, flows = attempt(fit, theme)
    return ResumePlan(
        theme,
        layout,
        flows,
        fit,
        base_pt,
        smallest_at_one * fit,
        records,
        show_footer,
        {"layout": time.perf_counter() - started},
    )


def _fit_one_page(
    attempt: Callable[[float, Theme], tuple[_Resume, list[FlowPage]]],
    theme: Theme,
    layout: _Resume,
    flows: list[FlowPage],
    smallest_at_one: float,
) -> tuple[float, _Resume, list[FlowPage]]:
    """The largest scale, never below the readable floor, at which the résumé is one page."""
    if len(flows) <= 1 or smallest_at_one <= 0:
        return 1.0, layout, flows
    floor = min(1.0, MIN_TEXT_PT / smallest_at_one)
    best = attempt(floor, theme)
    if len(best[1]) > 1:
        return floor, *best
    low, high = floor, 1.0
    for _ in range(_FIT_STEPS):
        middle = (low + high) / 2
        candidate = attempt(middle, theme)
        if len(candidate[1]) <= 1:
            low, best = middle, candidate
        else:
            high = middle
    return low, *best


def render_resume_document(result: Any, options: Any, *, title: str, footer: Any) -> NativeDocument:
    """Lay out and write a résumé; ``footer`` is the pipeline's FooterContext."""
    started = time.perf_counter()
    plan = plan_resume(result, options, direction=footer.document_direction, lang=footer.lang)
    theme, layout = plan.theme, plan.layout
    composer = layout.builder.composer
    mark = time.perf_counter()
    persian = footer.lang.lower().startswith("fa")
    labels = [_number(index + 1, persian) for index in range(len(plan.flows))]
    watermark = _watermark(result, options, theme, composer)
    pages: list[Page] = []
    for index, flow in enumerate(plan.flows):
        page = Page(theme.page_width, theme.page_height, label=labels[index])
        if theme.page is not None:
            page.rect(0, 0, theme.page_width, theme.page_height, fill=theme.page)
        if watermark is not None:
            watermark(page)
        draw_flow_page(
            page, flow, theme.margin_x, theme.margin_top, body_height=theme.content_height
        )
        if plan.show_footer:
            _footer(page, theme, composer, footer, labels[index], labels[-1])
        pages.append(page)
    timings = dict(plan.timings)
    timings["draw"] = time.perf_counter() - mark
    mark = time.perf_counter()
    data = PdfWriter(title=title, lang=footer.lang).render(pages)
    timings["write"] = time.perf_counter() - mark
    timings["total"] = time.perf_counter() - started
    return NativeDocument(
        data, 0, len(pages), list(layout.builder.warnings), timings, list(plan.records)
    )


def measure_resume(result: Any, options: Any, *, direction: str, lang: str) -> dict[str, Any]:
    """How the résumé prints: pages and, with one-page fitting, the scale it takes."""
    plan = plan_resume(result, options, direction=direction, lang=lang)
    return {
        "fit": "one-page" if result.fit_single_page else "none",
        "pages": len(plan.flows),
        "scale": round(plan.fit, 4),
        "base_pt": round(plan.base_pt, 2),
        "font_pt": round(plan.base_pt * plan.fit, 2),
        "smallest_text_pt": round(plan.smallest_pt, 2),
        "minimum_text_pt": MIN_TEXT_PT,
        "fits": len(plan.flows) <= 1,
    }
