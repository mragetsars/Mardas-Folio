"""Compose a whole Markdown, Note or Book publication with Folio's own engine.

The cover, contents, lists of objects, body, bibliography, running footer and
watermark are laid out here and written as one PDF. Navigation metadata the
publishing pipeline already owns (outline, page labels, XMP) is added afterwards
by :mod:`mardas_folio.publishing.pdf_output`.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup

from ..publishing.design_context import (
    cover_curves,
    first_metadata_value,
    localized_labels,
    metadata_items,
    metadata_path,
    resolve_cover_branding,
    resolved_appearance,
    stringify_metadata_value,
)
from ..render_contracts import WatermarkOptions
from .bidi import has_rtl
from .canvas import Page, mix
from .flow import draw_flow_page, page_of_names, paginate
from .fonts import library_for
from .htmlflow import PERSIAN_DIGITS, LayoutBuilder
from .images import Image, ImageError, load_image, load_image_file
from .paragraph import Composer, Line, TextStyle
from .pdf import PdfWriter
from .svg import SvgDrawing
from .theme import MM, Theme, build_theme, length_pt


@dataclass(slots=True)
class NativeDocument:
    data: bytes
    cover_pages: int
    page_count: int
    warnings: list[tuple[str, str]] = field(default_factory=list)
    timings: dict[str, float] = field(default_factory=dict)
    # Further quality-log records: (category, status, message, details).
    records: list[tuple[str, str, str, dict[str, Any]]] = field(default_factory=list)


@dataclass(slots=True)
class CoverContent:
    title: str
    subtitle: str
    eyebrow: str
    summary: list[str]
    details: list[tuple[str, list[str]]]
    brand_mode: str
    brand_name: str
    brand_footer: str
    brand_logo: Path | None
    brand_product: bool


def theme_for(result: Any, options: Any, *, direction: str, lang: str) -> Theme:
    from ..page_geometry import page_geometry

    appearance = resolved_appearance(result.metadata, options)
    geometry = page_geometry(options)
    theme = build_theme(
        options,
        palette=appearance.palette,
        mode=appearance.mode,
        style=appearance.style,
        direction=direction,
        lang=lang,
        page_width_mm=float(geometry["width_mm"]),
        page_height_mm=float(geometry["height_mm"]),
    )
    if getattr(result, "layout", "") == "note" and not theme.monochrome:
        # Plain notes often have no headings, links or rules to carry the accent.
        # Keep most of the paper's normal ink even for very bright custom colours.
        return replace(
            theme,
            ink=mix(theme.ink, theme.accent, 0.3),
            heading=mix(theme.heading, theme.accent, 0.45),
        )
    return theme


def render_document(result: Any, options: Any, *, title: str, footer: Any) -> NativeDocument:
    """Lay out and write the publication; ``footer`` is the pipeline's FooterContext."""
    started = time.perf_counter()
    timings: dict[str, float] = {}
    theme = theme_for(result, options, direction=footer.document_direction, lang=footer.lang)
    composer = Composer(library_for(options))
    builder = LayoutBuilder(theme, composer=composer)
    builder.h1_page_break = bool(getattr(options, "h1_page_break", False))
    if getattr(options, "toc", False) and result.toc_entries:
        label = _toc_label(result.toc_html, footer.lang)
        builder.contents(
            _toc_rows(result.toc_entries, footer.lang),
            label,
            int(getattr(options, "toc_depth", 6) or 6),
        )
        if getattr(options, "toc_page_break", False):
            builder.page_break()
    builder.html(result.reference_lists_html)
    builder.html(result.body_html)
    builder.html(result.bibliography_html)
    builder.trim_gap()
    timings["layout"] = time.perf_counter() - started

    mark = time.perf_counter()
    separator = theme.size * 1.3
    flows = paginate(builder.items, theme.content_height, separator)
    persian = footer.lang.lower().startswith("fa")
    labels = [_number(index + 1, persian) for index in range(len(flows))]
    for name, index in page_of_names(flows).items():
        builder.page_labels[name] = labels[index]
    timings["paginate"] = time.perf_counter() - mark

    mark = time.perf_counter()
    pages: list[Page] = []
    cover_pages = 0
    if getattr(options, "cover", False):
        pages.append(cover_page(theme, composer, cover_content(result, options, title, footer)))
        cover_pages = 1
    watermark = _watermark(result, options, theme, composer)
    policy = str(getattr(result, "page_numbers", "") or "")
    show_footer = not getattr(options, "no_header_footer", False) and policy != "never"
    if policy == "auto" and len(flows) <= 1:
        show_footer = False
    total = labels[-1] if labels else ""
    rule_width = theme.content_width * 0.3
    rule_x = theme.content_width - rule_width if theme.rtl else 0.0

    def note_rule(page: Page, x: float, y: float) -> None:
        middle = y + separator * 0.45
        page.line(
            x + rule_x, middle, x + rule_x + rule_width, middle, color=theme.line_strong, width=0.6
        )

    for index, flow in enumerate(flows):
        page = Page(theme.page_width, theme.page_height, label=labels[index])
        if theme.page is not None:
            page.rect(0, 0, theme.page_width, theme.page_height, fill=theme.page)
        if watermark is not None:
            watermark(page)
        draw_flow_page(
            page,
            flow,
            theme.margin_x,
            theme.margin_top,
            body_height=theme.content_height,
            note_separator=separator,
            note_rule=note_rule,
        )
        if show_footer:
            _footer(page, theme, composer, footer, labels[index], total)
        pages.append(page)
    timings["draw"] = time.perf_counter() - mark

    mark = time.perf_counter()
    writer = PdfWriter(title=title, lang=footer.lang)
    data = writer.render(pages)
    timings["write"] = time.perf_counter() - mark
    timings["total"] = time.perf_counter() - started
    return NativeDocument(data, cover_pages, len(pages), list(builder.warnings), timings)


def _number(value: int, persian: bool) -> str:
    text = str(value)
    return text.translate(PERSIAN_DIGITS) if persian else text


def _toc_label(toc_html: str, lang: str) -> str:
    if toc_html:
        from bs4 import BeautifulSoup

        heading = BeautifulSoup(toc_html, "html.parser").find(["h1", "h2", "h3"])
        if heading is not None and heading.get_text(strip=True):
            return heading.get_text(" ", strip=True)
    return "فهرست مطالب" if lang.lower().startswith("fa") else "Contents"


def _toc_rows(entries: list[Any], lang: str) -> list[tuple[int, str, str, str]]:
    """Contents rows as (depth, title, target, number) with the same 2-1 style numbers
    the HTML output prints, in Persian digits for Persian documents."""
    from ..markdown import _toc_tree
    from ..markup.bidi import localize_digits

    rows: list[tuple[int, str, str, str]] = []

    def walk(items: list[Any], depth: int) -> None:
        for item in items:
            rows.append(
                (depth, item.title, item.heading_id, localize_digits(item.number, lang=lang))
            )
            walk(item.children, depth + 1)

    walk(_toc_tree(list(entries)), 1)
    return rows


# Running footer -------------------------------------------------------------------
def _single_line(
    composer: Composer, text: str, style: TextStyle, limit: float, direction: str | None = None
) -> Line | None:
    if not text:
        return None
    line = composer.compose(
        [(text, style)], 1e6, base_style=style, line_height=1.2, direction=direction
    ).lines[0]
    if line.width <= limit:
        return line
    words = text.split()
    while len(words) > 1:
        words.pop()
        candidate = " ".join(words) + "…"
        line = composer.compose(
            [(candidate, style)], 1e6, base_style=style, line_height=1.2, direction=direction
        ).lines[0]
        if line.width <= limit:
            return line
    return line


def _footer(
    page: Page, theme: Theme, composer: Composer, context: Any, label: str, total: str
) -> None:
    size = 7.6
    rtl = context.document_direction == "rtl"
    persian = context.lang.lower().startswith("fa")
    style = TextStyle(theme.family, theme.rtl_family, size, color=theme.muted)
    left = theme.margin_x
    right = theme.page_width - theme.margin_x
    width = right - left
    rule_y = theme.page_height - theme.margin_bottom + min(theme.margin_bottom * 0.32, 18)
    page.line(left, rule_y, right, rule_y, color=theme.line, width=0.6)
    baseline = rule_y + size * 1.55
    title = _single_line(
        composer, context.title, style.derive(weight=700), width * 0.36, context.document_direction
    )
    meta = _single_line(composer, context.metadata, style, width * 0.3)
    number_text = f"صفحه {label} از {total}" if persian else f"Page {label}/{total}"
    number = _single_line(
        composer,
        number_text,
        style.derive(weight=700, color=theme.ink),
        width * 0.3,
        "rtl" if persian else "ltr",
    )
    if title is not None:
        x = right - title.width if rtl else left
        title.draw(page, x - title.offset, baseline - title.ascent)
    if meta is not None:
        meta.draw(page, (left + right - meta.width) / 2 - meta.offset, baseline - meta.ascent)
    if number is not None:
        x = left if rtl else right - number.width
        number.draw(page, x - number.offset, baseline - number.ascent)


# Watermark ------------------------------------------------------------------------
def _watermark(result: Any, options: Any, theme: Theme, composer: Composer):
    publication = getattr(result, "publication_watermark", None)
    image: Image | None = None
    if publication is not None:
        opacity = float(publication.opacity)
        width = float(publication.width_mm) * MM
        text = publication.text or ""
        if opacity == 0:
            return None
        if publication.image is not None:
            try:
                image = load_image(publication.image.data)
            except ImageError:
                image = None
    else:
        watermark = WatermarkOptions.from_options(options)
        if not watermark.enabled:
            return None
        opacity = float(watermark.opacity)
        text = watermark.text
        width = length_pt(watermark.width, 105 * MM, relative_to=theme.page_width)
        if watermark.image:
            try:
                image = load_image_file(Path(watermark.image))
            except (ImageError, OSError):
                image = None
    if image is None and not text:
        return None
    center_x = theme.page_width / 2
    center_y = theme.page_height / 2
    if image is not None:
        height = width * image.height / image.width if image.width else width

        def draw_image(page: Page) -> None:
            page.save()
            page.opacity(opacity)
            page.image(image, center_x - width / 2, center_y - height / 2, width, height)
            page.restore()

        return draw_image
    style = TextStyle(
        theme.heading_family, theme.heading_rtl_family, 100, weight=700, color=theme.heading
    )
    line = composer.compose([(text, style)], 1e6, base_style=style, line_height=1.0).lines[0]
    diagonal = math.hypot(theme.page_width, theme.page_height)
    size = min(140.0, 100 * diagonal * 0.6 / line.width) if line.width else 100.0
    style = style.derive(size=size)
    line = composer.compose([(text, style)], 1e6, base_style=style, line_height=1.0).lines[0]
    angle = -math.atan2(theme.page_height, theme.page_width)
    cos, sin = math.cos(angle), math.sin(angle)

    def draw_text(page: Page) -> None:
        page.save()
        page.opacity(opacity)
        page.transform(cos, sin, -sin, cos, center_x, center_y)
        line.draw(
            page, -line.width / 2 - line.offset, -(line.ascent - line.descent) / 2 - line.descent
        )
        page.restore()

    return draw_text


# Cover ----------------------------------------------------------------------------
def cover_content(result: Any, options: Any, title: str, context: Any) -> CoverContent:
    metadata = result.metadata
    labels = localized_labels(context.lang)
    author = (
        options.author
        if options.author is not None
        else first_metadata_value(metadata, "authors", "author")
    )
    description = (
        options.description
        if options.description is not None
        else first_metadata_value(metadata, "description", "summary")
    )
    details: list[tuple[str, list[str]]] = []
    authors = metadata_items(author)
    if authors:
        details.append((labels["authors"] if len(authors) > 1 else labels["author"], authors))
    date = stringify_metadata_value(first_metadata_value(metadata, "date"))
    if date:
        details.append((labels["date"], [date]))
    for label, *keys in (
        (labels["institution"], "institution", "university", "organization"),
        (labels["course"], "course", "lesson"),
        (labels["department"], "department"),
        (labels["supervisor"], "supervisor", "teacher", "advisor"),
        (labels["student_id"], "student_id", "student_number"),
        (labels["group"], "group", "team"),
        (labels["version"], "version"),
        (labels["status"], "status"),
        (labels["keywords"], "keywords", "tags"),
    ):
        value = first_metadata_value(metadata, *keys)
        if value in (None, ""):
            continue
        if isinstance(value, (list, tuple, set)) and label != labels["keywords"]:
            items = metadata_items(value)
        else:
            separator = "، " if context.document_direction == "rtl" else ", "
            items = [stringify_metadata_value(value, item_separator=separator)]
        items = [item for item in items if item]
        if items:
            details.append((label, items))
    eyebrow = (
        stringify_metadata_value(
            first_metadata_value(
                metadata,
                "cover_label",
                "cover_eyebrow",
                "document_label",
                "eyebrow",
                "document_type",
                "type",
            )
        )
        or labels["generated_document"]
    )
    base_dir = Path(options.input_path).resolve().parent
    cover_options = options
    try:
        logo = metadata_path(first_metadata_value(metadata, "cover_logo", "logo"), base_dir)
    except Exception:
        logo = None
    if logo and not options.cover_logo:
        cover_options = replace(options, cover_logo=logo)
    branding = resolve_cover_branding(metadata, cover_options, base_dir)
    summary_text = stringify_metadata_value(description, item_separator="\n")
    summary = [
        part.strip() for part in summary_text.replace("\r", "").split("\n\n") if part.strip()
    ]
    return CoverContent(
        title=str(title),
        subtitle=stringify_metadata_value(first_metadata_value(metadata, "subtitle", "subject")),
        eyebrow=eyebrow,
        summary=summary,
        details=details,
        brand_mode=branding.mode,
        brand_name=branding.name,
        brand_footer=branding.footer,
        brand_logo=branding.logo,
        brand_product=branding.product,
    )


def _compose(
    composer: Composer,
    text: str,
    style: TextStyle,
    width: float,
    *,
    align: str = "start",
    direction: str,
    leading: float,
) -> list[Line]:
    if not text:
        return []
    return composer.compose(
        [(text, style)],
        width,
        base_style=style,
        align=align,
        direction=direction,
        line_height=leading,
    ).lines


def _draw_lines(page: Page, lines: list[Line], x: float, y: float) -> float:
    for line in lines:
        line.draw(page, x, y)
        y += line.height
    return y


def cover_page(theme: Theme, composer: Composer, cover: CoverContent) -> Page:
    page = Page(theme.page_width, theme.page_height, label=None)
    width = theme.page_width
    height = theme.page_height
    rtl = theme.direction == "rtl"
    direction = theme.direction
    if theme.page is not None:
        page.rect(0, 0, width, height, fill=theme.page)
    accent = theme.accent
    for x, y, *curve in cover_curves(width, height, rtl):
        page.path(
            [("M", x, y), ("C", *curve)],
            stroke=theme.accent_line,
            line_width=0.65,
        )
    left = theme.margin_x
    content_width = width - 2 * theme.margin_x
    base = TextStyle(theme.family, theme.rtl_family, theme.size, color=theme.ink)
    heading = base.derive(
        family=theme.heading_family, rtl_family=theme.heading_rtl_family, color=theme.heading
    )

    # Brand mark at the top start corner.
    top = max(theme.margin_top, 16 * MM)
    if cover.brand_mode != "off":
        _draw_brand(page, theme, composer, cover, base, left, top, content_width, rtl)

    # Title block.
    y = height * 0.3
    eyebrow_style = base.derive(size=8.4, weight=700, color=accent)
    eyebrow = _compose(
        composer,
        cover.eyebrow.upper(),
        eyebrow_style,
        content_width,
        direction=direction,
        leading=1.2,
    )
    if eyebrow:
        line = eyebrow[0]
        line.draw(page, left, y)
        y += line.height + 7 * MM
    title_size = 30.0 if len(cover.title) < 48 else 25.0
    title_lines = _compose(
        composer,
        cover.title,
        heading.derive(size=title_size, weight=700),
        content_width * 0.92,
        direction=direction,
        leading=1.18,
    )
    title_x = left + (content_width * 0.08 if rtl else 0.0)
    y = _draw_lines(page, title_lines, title_x, y)
    if cover.subtitle:
        y += 3.2 * MM
        subtitle_lines = _compose(
            composer,
            cover.subtitle,
            base.derive(size=14.5, color=theme.muted),
            content_width * 0.9,
            direction=direction,
            leading=1.35,
        )
        y = _draw_lines(page, subtitle_lines, left + (content_width * 0.1 if rtl else 0.0), y)
    if cover.summary:
        y += 7 * MM
        page.rect(
            left + content_width - 28 * MM if rtl else left,
            y,
            28 * MM,
            1.6,
            fill=accent,
            radius=0.8,
        )
        y += 6 * MM
        for paragraph in cover.summary:
            lines = _compose(
                composer,
                paragraph.replace("\n", " "),
                base.derive(size=11.2, color=mix(theme.ink, theme.muted, 0.25)),
                content_width * 0.86,
                direction=direction,
                leading=1.6,
            )
            y = (
                _draw_lines(page, lines, left + (content_width * 0.14 if rtl else 0.0), y)
                + 2.5 * MM
            )

    # Details grid anchored to the bottom margin.
    if cover.details:
        _draw_details(page, theme, composer, cover.details, base, left, content_width, rtl, y)
    return page


def _draw_brand(
    page: Page,
    theme: Theme,
    composer: Composer,
    cover: CoverContent,
    base: TextStyle,
    left: float,
    top: float,
    width: float,
    rtl: bool,
) -> None:
    direction = "rtl" if rtl else "ltr"
    if cover.brand_mode == "subtle" and cover.brand_product:
        lines = _compose(
            composer,
            f"Generated with {cover.brand_name}",
            base.derive(size=8, color=theme.muted, weight=700),
            width,
            direction="ltr",
            leading=1.2,
        )
        if lines:
            x = left + width - lines[0].width if rtl else left
            lines[0].draw(page, x - lines[0].offset, top)
        return
    logo: Image | SvgDrawing | None = None
    if cover.brand_mode == "full" and cover.brand_logo is not None:
        try:
            if cover.brand_product and cover.brand_logo.suffix == ".svg":
                svg = BeautifulSoup(cover.brand_logo.read_text(encoding="utf-8"), "html.parser").svg
                if svg is not None:
                    logo = SvgDrawing.from_element(svg)
            else:
                logo = load_image_file(cover.brand_logo)
        except (ImageError, OSError):
            logo = None
    mark = 11 * MM if cover.brand_mode == "full" and (logo or not cover.brand_product) else 0.0
    # The first curve starts at 47% of the paper width. Keep the brand
    # on the start side, including the margin, logo and gap.
    gap = 3.2 * MM if mark else 0.0
    text_width = max(base.size, 0.45 * theme.page_width - left - mark - gap)
    name_lines = _compose(
        composer,
        cover.brand_name,
        base.derive(size=9.2, weight=700, color=theme.heading),
        text_width,
        direction=direction,
        leading=1.2,
    )
    footer_lines = (
        _compose(
            composer,
            cover.brand_footer,
            base.derive(size=7.8, color=theme.muted),
            text_width,
            direction=direction,
            leading=1.25,
        )
        if cover.brand_footer
        else []
    )
    text_height = sum(line.height for line in name_lines + footer_lines)
    block_height = max(mark, text_height)
    mark_x = left + width - mark if rtl else left
    text_edge = mark_x - gap if rtl else left + mark + gap
    if mark:
        if isinstance(logo, SvgDrawing):
            logo.draw(page, mark_x, top + (block_height - mark) / 2, mark)
        elif logo is not None:
            ratio = logo.width / logo.height if logo.height else 1.0
            logo_w, logo_h = (mark, mark / ratio) if ratio >= 1 else (mark * ratio, mark)
            offset = mark - logo_w if rtl else 0.0
            page.image(logo, mark_x + offset, top + (block_height - logo_h) / 2, logo_w, logo_h)
        else:
            page.rect(
                mark_x,
                top + (block_height - mark) / 2,
                mark,
                mark,
                fill=theme.accent,
                radius=mark * 0.28,
            )
            initial = _compose(
                composer,
                (cover.brand_name.strip()[:1] or "M").upper(),
                base.derive(size=mark * 0.55, weight=700, color=(1.0, 1.0, 1.0)),
                mark,
                direction="ltr",
                leading=1.0,
            )
            if initial:
                line = initial[0]
                line.draw(
                    page,
                    mark_x + (mark - line.width) / 2 - line.offset,
                    top + (block_height - line.height) / 2,
                )
    y = top + (block_height - text_height) / 2
    for line in name_lines + footer_lines:
        x = (text_edge - line.width) if rtl else text_edge
        line.draw(page, x - line.offset, y)
        y += line.height


def _draw_details(
    page: Page,
    theme: Theme,
    composer: Composer,
    details: list[tuple[str, list[str]]],
    base: TextStyle,
    left: float,
    width: float,
    rtl: bool,
    content_bottom: float,
) -> None:
    direction = "rtl" if rtl else "ltr"
    columns = 3 if len(details) > 4 else 2
    gutter = 6 * MM
    column_width = (width - gutter * (columns - 1)) / columns
    label_style = base.derive(size=7.4, weight=700, color=theme.muted)
    value_style = base.derive(size=9.6, weight=700, color=theme.heading)
    cards: list[tuple[list[Line], list[Line]]] = []
    for label, values in details:
        label_lines = _compose(
            composer, label, label_style, column_width, direction=direction, leading=1.3
        )
        value_lines: list[Line] = []
        for value in values[:6]:
            value_lines.extend(
                _compose(
                    composer,
                    value,
                    value_style,
                    column_width,
                    # Keep identifiers such as 1.0.0-beta.1 in visual order on RTL covers.
                    direction="rtl" if rtl and has_rtl(value) else "ltr",
                    align="right" if rtl else "left",
                    leading=1.35,
                )
            )
        cards.append((label_lines, value_lines))
    rows = [cards[index : index + columns] for index in range(0, len(cards), columns)]
    row_heights = [
        max(sum(line.height for line in a + b) for a, b in row) + 3.2 * MM for row in rows
    ]
    total = sum(row_heights) + 2.5 * MM * (len(rows) - 1)
    bottom = theme.page_height - max(theme.margin_bottom, 16 * MM)
    y = max(bottom - total, content_bottom + 10 * MM)
    rule_color = theme.line
    page.line(left, y - 4 * MM, left + width, y - 4 * MM, color=rule_color, width=0.7)
    for row, row_height in zip(rows, row_heights, strict=True):
        for index, (label_lines, value_lines) in enumerate(row):
            column = index if not rtl else columns - 1 - index
            x = left + column * (column_width + gutter)
            cy = y
            for line in label_lines + value_lines:
                line.draw(page, x, cy)
                cy += line.height
                if line is (label_lines[-1] if label_lines else None):
                    cy += 1.2
        y += row_height + 2.5 * MM
