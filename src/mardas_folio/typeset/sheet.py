"""The canonical Sheet template, set by Folio's own typesetter.

A Sheet page is a fixed grid on its own paper. Each cell is a small document set with the
canonical document template at the cell's own size, leading, alignment and direction, with
headings scaled for a small area. A cell whose content is taller than its area shrinks when
its fit policy allows: the type down to the cell's readable minimum and pictures further.
A cell that still does not fit is reported, never clipped or hidden.

The PDF export, the editor's print-fit check and cell continuation all read the same
:class:`SheetPlan`, so what the editor reports is what the PDF prints.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Any

from bs4 import BeautifulSoup
from bs4.element import Tag

from .canvas import Page
from .document import NativeDocument, _footer, _number, _watermark, theme_for
from .flow import Box, FlowPage, Gap, Placement, draw_flow_page
from .fonts import library_for
from .htmlflow import Ctx, LayoutBuilder, first_strong
from .images import Image
from .paragraph import Composer
from .pdf import PdfWriter
from .svg import SvgDrawing
from .theme import MM, Theme

# Headings inside a cell step up gently: 1.57, 1.40, 1.25 and 1.12 times the cell's type.
CELL_TYPE_SCALE = 1.12
TITLE_SPACE_MM = 3.0
DEFAULT_PADDING_MM = 1.5
_FIT_STEPS = 9
_LOWEST_SCALE = 0.3
_SLOP = 1.0
_VERTICAL = {"start": 0.0, "center": 0.5, "end": 1.0}


@dataclass(slots=True)
class CellLayout:
    """A cell's content stacked from the top of its inner area."""

    flow: FlowPage
    content: float
    height: float
    separator: float
    warnings: list[tuple[str, str]] = field(default_factory=list)


@dataclass(slots=True)
class CellFit:
    layout: CellLayout
    font: float
    scale: float
    fits: bool
    # The content's height at the cell's own size, before any shrinking.
    natural: float


@dataclass(slots=True)
class PlacedCell:
    """A cell in its grid area, with the appearance it resolves to."""

    id: str
    index: int
    node: Tag
    left: float
    top: float
    width: float
    height: float
    pad: float
    direction: str
    align: str
    leading: float
    font: float
    minimum: float
    shrink: bool
    border: bool
    vertical: str

    @property
    def inner_width(self) -> float:
        return max(1.0, self.width - 2 * self.pad)

    @property
    def inner_height(self) -> float:
        return max(1.0, self.height - 2 * self.pad)


@dataclass(slots=True)
class PlacedPage:
    theme: Theme
    title: FlowPage | None
    title_height: float
    cells: list[PlacedCell]


def tracks(weights: tuple[float, ...], total: float, gap: float) -> list[tuple[float, float]]:
    """(start, size) of each grid track sharing ``total`` by weight, ``gap`` apart."""
    usable = max(0.0, total - gap * (len(weights) - 1))
    whole = sum(weights) or 1.0
    found: list[tuple[float, float]] = []
    position = 0.0
    for weight in weights:
        size = usable * weight / whole
        found.append((position, size))
        position += size + gap
    return found


def span(grid: list[tuple[float, float]], first: int, count: int) -> tuple[float, float]:
    start = grid[first][0]
    last = grid[min(first + count, len(grid)) - 1]
    return start, last[0] + last[1] - start


def layout_cell(
    node: Tag,
    theme: Theme,
    composer: Composer,
    images: dict[str, Image | SvgDrawing | None],
    *,
    width: float,
    height: float,
    font: float,
    leading: float,
    align: str,
    direction: str,
    visuals: float = 1.0,
) -> CellLayout:
    cell_theme = replace(
        theme, size=font, leading=leading, direction=direction, scale=CELL_TYPE_SCALE
    )
    builder = LayoutBuilder(
        cell_theme,
        composer=composer,
        compact_headings=True,
        heading_align=align if align in ("center", "end") else None,
        image_limit=max(1.0, height * visuals),
    )
    builder._images = images
    builder.blocks(node, Ctx(0.0, width, direction, builder.body, (), align, leading))
    flow, content = _stack(builder)
    separator = font * 1.3 if flow.notes else 0.0
    return CellLayout(
        flow, content, content + flow.notes_height(separator), separator, builder.warnings
    )


def fit_cell(
    attempt: Callable[[float, float], CellLayout],
    *,
    base: float,
    minimum: float,
    room: float,
    shrink: bool,
) -> CellFit:
    """The largest type (and picture) scale at which the cell's content fits ``room``."""
    layout = attempt(base, 1.0)
    natural = layout.height
    if natural <= room + _SLOP:
        return CellFit(layout, base, 1.0, True, natural)
    if not shrink:
        return CellFit(layout, base, 1.0, False, natural)
    floor = min(base, minimum)

    def font(scale: float) -> float:
        return max(floor, base * scale)

    best = attempt(font(_LOWEST_SCALE), _LOWEST_SCALE)
    if best.height > room + _SLOP:
        return CellFit(best, font(_LOWEST_SCALE), _LOWEST_SCALE, False, natural)
    low, high = _LOWEST_SCALE, 1.0
    for _ in range(_FIT_STEPS):
        middle = (low + high) / 2
        candidate = attempt(font(middle), middle)
        if candidate.height <= room + _SLOP:
            low, best = middle, candidate
        else:
            high = middle
    return CellFit(best, font(low), low, True, natural)


class SheetPlan:
    """Every Sheet page's geometry and every cell's grid area and appearance."""

    def __init__(self, result: Any, options: Any, *, direction: str, lang: str) -> None:
        from ..sheet import DEFAULT_MIN_FONT_PT

        self.result = result
        self.options = options
        self.sheet = sheet = result.sheet
        self.base = theme_for(result, options, direction=direction, lang=lang)
        self.composer = Composer(library_for(options))
        self.images: dict[str, Image | SvgDrawing | None] = {}
        soup = BeautifulSoup(result.body_html or "", "html.parser")
        sections = soup.select("section.folio-sheet-page")
        font = float(getattr(options, "body_size_pt", 11.0) or 11.0)
        leading = float(getattr(options, "body_leading", 1.6) or 1.6)
        align = str(getattr(options, "paragraph_align", "justify") or "justify")
        self.pages: list[PlacedPage] = []
        for sheet_page, section in zip(sheet.pages, sections, strict=False):
            layout = sheet.layout_for(sheet_page)
            width_mm, height_mm = layout.dimensions_mm
            margin = layout.margin_mm * MM
            theme = replace(
                self.base,
                page_width=width_mm * MM,
                page_height=height_mm * MM,
                margin_top=margin,
                margin_bottom=margin,
                margin_x=margin,
            )
            title, title_height = self._title(section, theme)
            top = margin + (title_height + TITLE_SPACE_MM * MM if title is not None else 0.0)
            gap = layout.gap_mm * MM
            columns = tracks(layout.columns, theme.content_width, gap)
            rows = tracks(layout.rows, theme.page_height - margin - top, gap)
            nodes = _cell_nodes(section)
            cells: list[PlacedCell] = []
            for index, cell in enumerate(sheet_page.cells):
                node = nodes.get(cell.id)
                if node is None:
                    continue
                look = sheet.appearance_for(cell, sheet_page)
                x, cell_width = span(columns, cell.column, cell.column_span)
                y, cell_height = span(rows, cell.row, cell.row_span)
                pad = look.padding_mm if look.padding_mm is not None else DEFAULT_PADDING_MM
                cells.append(
                    PlacedCell(
                        id=cell.id,
                        index=index,
                        node=node,
                        left=margin + x,
                        top=top + y,
                        width=cell_width,
                        height=cell_height,
                        pad=pad * MM,
                        direction=look.direction or first_strong(node.get_text()) or direction,
                        align=look.align or align,
                        leading=look.line_height or leading,
                        font=look.font_size_pt or font,
                        minimum=look.min_font_size_pt or DEFAULT_MIN_FONT_PT,
                        shrink=(look.fit or "shrink") == "shrink",
                        border=bool(look.border),
                        vertical=look.vertical_align or "start",
                    )
                )
            self.pages.append(PlacedPage(theme, title, title_height, cells))

    def _title(self, section: Tag, theme: Theme) -> tuple[FlowPage | None, float]:
        heading = section.find("h2", class_="folio-sheet-page-title")
        if not isinstance(heading, Tag):
            return None, 0.0
        for link in heading.find_all("a"):
            link.unwrap()
        builder = LayoutBuilder(theme, composer=self.composer)
        builder._images = self.images
        builder.block(heading, builder.root())
        return _stack(builder)

    def attempt(
        self, page: PlacedPage, cell: PlacedCell, size: float, visuals: float
    ) -> CellLayout:
        return layout_cell(
            cell.node,
            page.theme,
            self.composer,
            self.images,
            width=cell.inner_width,
            height=cell.inner_height,
            font=size,
            leading=cell.leading,
            align=cell.align,
            direction=cell.direction,
            visuals=visuals,
        )

    def fit(self, page: PlacedPage, cell: PlacedCell) -> CellFit:
        return fit_cell(
            lambda size, visuals: self.attempt(page, cell, size, visuals),
            base=cell.font,
            minimum=cell.minimum,
            room=cell.inner_height,
            shrink=cell.shrink,
        )

    def draw(self, index: int, page: Page) -> list[tuple[PlacedCell, CellFit]]:
        """Draw page ``index``'s title and cells; a cell that cannot fit its area is an error."""
        from ..sheet import SheetSourceError

        placed = self.pages[index]
        theme = placed.theme
        if placed.title is not None:
            draw_flow_page(
                page,
                placed.title,
                theme.margin_x,
                theme.margin_top,
                body_height=placed.title_height,
            )
        drawn: list[tuple[PlacedCell, CellFit]] = []
        for cell in placed.cells:
            fitted = self.fit(placed, cell)
            if not fitted.fits:
                raise SheetSourceError(
                    f"Sheet.pages[{index}].cells[{cell.index}]",
                    f"Page {index + 1}, cell {cell.index + 1} exceeds its print area. "
                    "Make more room in the grid, shorten the content, or move a cell to "
                    "another page.",
                    code="MARDAS-SHEET-OVERFLOW",
                )
            if cell.border:
                page.rect(
                    cell.left,
                    cell.top,
                    cell.width,
                    cell.height,
                    stroke=theme.line_strong,
                    line_width=0.75,
                )
            layout = fitted.layout
            shift = max(0.0, cell.inner_height - layout.height) * _VERTICAL.get(cell.vertical, 0.0)
            draw_flow_page(
                page,
                layout.flow,
                cell.left + cell.pad,
                cell.top + cell.pad + shift,
                body_height=layout.height,
                note_separator=layout.separator,
                note_rule=_note_rule(
                    theme, cell.inner_width, layout.separator, cell.direction == "rtl"
                ),
            )
            drawn.append((cell, fitted))
        return drawn


def measure_plan(plan: SheetPlan) -> list[dict[str, Any]]:
    """Every cell at its own size, then after its fit policy has shrunk what it may."""
    page_ids = [item.id for item in plan.sheet.pages]
    found: list[dict[str, Any]] = []
    for page_index, page in enumerate(plan.pages):
        for cell in page.cells:
            fitted = plan.fit(page, cell)
            room = cell.inner_height
            found.append(
                {
                    "page": page_index,
                    "page_id": page_ids[page_index],
                    "cell": cell.id,
                    "base_pt": round(cell.font, 2),
                    "fill": round(fitted.natural / room, 3) if room > 0 else 0.0,
                    "overflow": fitted.natural > room + _SLOP,
                    "fitted_pt": round(min(cell.font, fitted.font), 2),
                    "fits": fitted.fits,
                }
            )
    return found


def render_sheet_document(result: Any, options: Any, *, title: str, footer: Any) -> NativeDocument:
    """Lay out and write a Sheet: one PDF page for each Sheet page."""
    started = time.perf_counter()
    plan = SheetPlan(result, options, direction=footer.document_direction, lang=footer.lang)
    persian = footer.lang.lower().startswith("fa")
    labels = [_number(index + 1, persian) for index in range(len(plan.pages))]
    show_footer = (
        not getattr(options, "no_header_footer", False)
        and str(getattr(result, "page_numbers", "") or "") != "never"
    )
    warnings: list[tuple[str, str]] = []
    records: list[tuple[str, str, str, dict[str, Any]]] = []
    pages: list[Page] = []
    watermarks: dict[tuple[float, float], Any] = {}
    for page_index, placed in enumerate(plan.pages):
        theme = placed.theme
        size = (theme.page_width, theme.page_height)
        if size not in watermarks:
            watermarks[size] = _watermark(result, options, theme, plan.composer)
        page = Page(theme.page_width, theme.page_height, label=labels[page_index])
        if theme.page is not None:
            page.rect(0, 0, theme.page_width, theme.page_height, fill=theme.page)
        if watermarks[size] is not None:
            watermarks[size](page)
        for cell, fitted in plan.draw(page_index, page):
            if fitted.scale < 1:
                details = {
                    "page": page_index,
                    "cell": cell.id,
                    "from": round(cell.font, 2),
                    "to": round(fitted.font, 2),
                    "visuals": round(fitted.scale, 3),
                }
                records.append(
                    (
                        "sheet-fit",
                        "warning",
                        f"Sheet cell {cell.id} was reduced from {cell.font:g} pt to "
                        f"{details['to']:g} pt to fit its grid area.",
                        details,
                    )
                )
            for warning in fitted.layout.warnings:
                if warning not in warnings:
                    warnings.append(warning)
        if show_footer:
            _footer(page, theme, plan.composer, footer, labels[page_index], labels[-1])
        pages.append(page)
    timings = {"layout": time.perf_counter() - started}
    mark = time.perf_counter()
    data = PdfWriter(title=title, lang=footer.lang).render(pages)
    timings["write"] = time.perf_counter() - mark
    timings["total"] = time.perf_counter() - started
    return NativeDocument(data, 0, len(pages), warnings, timings, records)


def _cell_nodes(section: Tag) -> dict[str, Tag]:
    found: dict[str, Tag] = {}
    for cell in section.select("div.folio-sheet-cell"):
        content = cell.find("div", class_="folio-sheet-cell-content")
        found[str(cell.get("data-sheet-cell") or "")] = (
            content if isinstance(content, Tag) else cell
        )
    return found


def _stack(builder: LayoutBuilder) -> tuple[FlowPage, float]:
    """The builder's boxes stacked top to bottom, with the gaps between them."""
    builder.trim_gap()
    placements: list[Placement] = []
    y = pending = 0.0
    for item in builder.items:
        if isinstance(item, Gap):
            pending = max(pending, item.height) if placements else 0.0
        elif isinstance(item, Box):
            y += pending
            placements.append(Placement(item, y, pending))
            y += item.height
            pending = 0.0
    return FlowPage(placements), y


def _note_rule(theme: Theme, width: float, separator: float, rtl: bool):
    rule = width * 0.3
    offset = width - rule if rtl else 0.0

    def draw(page: Page, x: float, y: float) -> None:
        middle = y + separator * 0.45
        page.line(x + offset, middle, x + offset + rule, middle, color=theme.line_strong, width=0.5)

    return draw
