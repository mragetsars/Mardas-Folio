"""Measure Sheet cells in the print layout and continue an overflowing cell on later pages.

Both answers come from the same composition, stylesheet, fonts and MathJax pass as the exported
PDF, so they are exact for that engine rather than estimates: a cell either fits its grid area in
Chromium's print layout or it does not.

Continuation never rewrites what a person wrote. It cuts the cell's Markdown only at the start of
a top-level block or of a top-level list item, so every piece is the author's own text in its own
order, and the pieces concatenated give back the original source.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any

from markdown_it import MarkdownIt

from ..render_contracts import PdfOptions, RenderCancelledError
from ..sheet import MAX_SHEET_CELLS, MAX_SHEET_PAGES, Sheet, SheetSourceError
from .html_document import _apply_resolved_appearance, build_html
from .sheet_composition import compose_sheet, fit_sheet_cells

if TYPE_CHECKING:
    from playwright.sync_api import Page

    from .browser_session import RenderSession

# Candidates tried in one page load; two rounds settle a cell with up to ~250 blocks.
_PROBES_PER_ROUND = 16

_EXCEEDS = """
const slop = 1;
const exceeds = cell => cell.scrollHeight > cell.clientHeight + slop ||
  cell.scrollWidth > cell.clientWidth + slop ||
  Array.from(cell.querySelectorAll('.table-wrap, .code-block, pre, mjx-container'))
    .some(node => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + slop);
"""

_MEASURE = (
    "() => {"
    + _EXCEEDS
    + """
  const cells = [];
  for (const [pageIndex, page] of Array.from(document.querySelectorAll('.folio-sheet-page')).entries()) {
    for (const cell of page.querySelectorAll('.folio-sheet-cell')) {
      const style = getComputedStyle(cell);
      const content = cell.querySelector('.folio-sheet-cell-content');
      const room = cell.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const used = content ? content.getBoundingClientRect().height : 0;
      cells.push({
        page: pageIndex,
        cell: cell.dataset.sheetCell,
        base_pt: Number((parseFloat(style.fontSize) * 0.75).toFixed(2)),
        fill: room > 0 ? Number((used / room).toFixed(3)) : 0,
        overflow: exceeds(cell),
      });
    }
  }
  return cells;
}"""
)

_AFTER_FIT = (
    "() => {"
    + _EXCEEDS
    + """
  return Array.from(document.querySelectorAll('.folio-sheet-cell')).map(cell => ({
    cell: cell.dataset.sheetCell,
    fits: !exceeds(cell),
    pt: Number((parseFloat(getComputedStyle(cell).fontSize) * 0.75).toFixed(2)),
  }));
}"""
)

_PROBE_FITS = (
    "() => {"
    + _EXCEEDS
    + """
  return Array.from(document.querySelectorAll('.folio-sheet-cell'))
    .map(cell => !exceeds(cell));
}"""
)


@dataclass(frozen=True, slots=True)
class Continuation:
    """The cell's text cut into pieces, each placed in the same grid area of its own page."""

    pieces: tuple[str, ...]
    # Indexes of pieces that are a single block too large for the cell at its base size.
    oversized: tuple[int, ...]


def split_points(markdown: str) -> list[int]:
    """Character offsets where a top-level block or top-level list item starts (offset 0 excluded).

    Display math is hidden from the block parser first, so a ``$$`` block always travels with the
    block before it and is never cut.
    """
    from ..markdown import _mask_display_math

    parser = MarkdownIt("gfm-like", {"html": True, "linkify": False})
    parser.enable(["table", "strikethrough"])
    lines = markdown.splitlines(keepends=True)
    starts: list[int] = [0]
    for line in lines:
        starts.append(starts[-1] + len(line))
    offsets: set[int] = set()
    depth = 0
    after_heading = False
    for token in parser.parse(_mask_display_math(markdown)):
        top_level_block = token.level == 0 and token.nesting >= 0
        list_item = token.type == "list_item_open" and depth == 1 and token.level == 1
        if token.map and (top_level_block or list_item):
            line = int(token.map[0])
            # A heading keeps the block after it: no page may end on a heading.
            if 0 < line < len(lines) and not (top_level_block and after_heading):
                offsets.add(starts[line])
        if top_level_block:
            after_heading = token.type == "heading_open"
        if token.type in {"bullet_list_open", "ordered_list_open"}:
            depth += 1
        elif token.type in {"bullet_list_close", "ordered_list_close"}:
            depth -= 1
    return sorted(offsets)


def _measure_options(options: PdfOptions) -> PdfOptions:
    # Measuring prints nothing: no cover, contents, watermark or quality report sidecar.
    return replace(options, cover=False, toc=False, quality_report=None, debug_html=None)


def _load(page: Page, sheet: Sheet, options: PdfOptions) -> None:
    result = compose_sheet(sheet, options)
    _apply_resolved_appearance(result.metadata, options)
    html_text = build_html(
        result, options, include_cover=False, include_content=True, include_watermark=False
    )
    page.set_content(html_text, wait_until="load")
    page.evaluate("() => document.fonts && document.fonts.ready")
    if not options.no_mathjax:
        page.evaluate(
            """async () => {
              if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise)
                await window.MathJax.startup.promise;
              if (window.MathJax && window.MathJax.typesetPromise)
                await window.MathJax.typesetPromise();
            }"""
        )
    page.emulate_media(media="print")


def measure_sheet(sheet: Sheet, options: PdfOptions, page: Page) -> dict[str, Any]:
    """Report every cell at its base size, then after the fit policy has shrunk what it may."""
    options = _measure_options(options)
    _load(page, sheet, options)
    cells: list[dict[str, Any]] = page.evaluate(_MEASURE)
    fit_sheet_cells(page)
    # Cell IDs are unique within a Sheet, so the order of both lists is the same.
    after = page.evaluate(_AFTER_FIT)
    page_ids = [item.id for item in sheet.pages]
    for item, fitted in zip(cells, after, strict=True):
        item["page_id"] = page_ids[item["page"]]
        item["fitted_pt"] = min(item["base_pt"], fitted["pt"])
        item["fits"] = fitted["fits"]
    return {
        "cells": cells,
        "pages": len(sheet.pages),
        "overflowing": sum(1 for item in cells if not item["fits"]),
        "shrunk": sum(1 for item in cells if item["fitted_pt"] < item["base_pt"]),
    }


def _probe_sheet(
    sheet: Sheet, page_index: int, cell_index: int, candidates: list[str], *, title: str
) -> Sheet:
    """One page per candidate: the cell alone in its grid area, at its base size, never shrunk.

    Grid tracks are fractions of the page, so the other cells of the page do not change this
    cell's box; a page title does, which is why the first piece is measured under it.
    """
    source_page = sheet.pages[page_index]
    cell = source_page.cells[cell_index]
    fixed = replace(cell.appearance, fit="none")
    pages = tuple(
        replace(
            source_page,
            id=f"probe-{index}",
            title=title,
            cells=(replace(cell, id=f"probe-{index}", markdown=text, appearance=fixed),),
        )
        for index, text in enumerate(candidates)
    )
    return replace(sheet, pages=pages)


def continue_cell(
    sheet: Sheet,
    options: PdfOptions,
    page: Page,
    *,
    page_id: str,
    cell_id: str,
    cancelled: Callable[[], bool] | None = None,
) -> Continuation:
    """Cut a cell's text into the longest pieces that each fit its grid area at its base size."""
    options = _measure_options(options)
    page_index = next((i for i, item in enumerate(sheet.pages) if item.id == page_id), None)
    if page_index is None:
        raise SheetSourceError("page_id", "is not a page of this Sheet.")
    source_page = sheet.pages[page_index]
    cell_index = next((i for i, item in enumerate(source_page.cells) if item.id == cell_id), None)
    if cell_index is None:
        raise SheetSourceError("cell_id", "is not a cell of that page.")
    text = source_page.cells[cell_index].markdown
    cuts = [0, *split_points(text), len(text)]
    room_pages = MAX_SHEET_PAGES - len(sheet.pages)
    room_cells = MAX_SHEET_CELLS - sum(len(item.cells) for item in sheet.pages)
    pieces: list[str] = []
    oversized: list[int] = []
    start = 0  # index into cuts
    while start < len(cuts) - 1:
        if cancelled is not None and cancelled():
            raise RenderCancelledError("Continuation was cancelled.")
        if len(pieces) > min(room_pages, room_cells):
            raise SheetSourceError(
                "Sheet.pages",
                f"continuing this cell needs more than the {MAX_SHEET_PAGES} pages a Sheet allows.",
                code="MARDAS-SHEET-LIMIT",
            )
        # The furthest cut whose piece still fits. Taller text never fits where shorter text
        # did not, so each round narrows the gap between the best fit and the first failure.
        title = source_page.title if start == 0 else ""
        low, high = start + 1, len(cuts) - 1
        best: int | None = None
        while True:
            span = list(range(low, high + 1))
            if len(span) > _PROBES_PER_ROUND:
                step = (len(span) - 1) / (_PROBES_PER_ROUND - 1)
                span = sorted({span[round(i * step)] for i in range(_PROBES_PER_ROUND)})
            candidates = [text[cuts[start] : cuts[end]] for end in span]
            probe = _probe_sheet(sheet, page_index, cell_index, candidates, title=title)
            _load(page, probe, options)
            fits = page.evaluate(_PROBE_FITS)
            for end, ok in zip(span, fits, strict=True):
                if ok and (best is None or end > best):
                    best = end
            if best is None:
                # Even its first block is too tall: it becomes a piece of its own, reported.
                end = start + 1
                oversized.append(len(pieces))
                break
            failing = [end for end, ok in zip(span, fits, strict=True) if not ok and end > best]
            if not failing or min(failing) == best + 1:
                end = best
                break
            low, high = best + 1, min(failing) - 1
        pieces.append(text[cuts[start] : cuts[end]])
        start = end
    if not pieces:
        pieces.append(text)
    return Continuation(tuple(pieces), tuple(oversized))


def sheet_layout_request(
    method: str,
    options: PdfOptions,
    content: str,
    *,
    page_id: str | None,
    cell_id: str | None,
    session: RenderSession | None,
    cancelled: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    """Serve ``sheet.measure`` and ``sheet.continue_cell`` for an unsaved Sheet buffer."""
    from ..engine_errors import EngineError
    from ..quality import RenderQualityError
    from ..sheet import parse_sheet
    from ..source_documents import document_options
    from .browser_session import _render_page
    from .quality import _resolve_quality_options

    sheet = parse_sheet(content)
    if method == "sheet.continue_cell" and not (page_id and cell_id):
        raise EngineError(
            "Continuing a cell needs its page_id and cell_id.", code="MARDAS-INVALID-PARAMS"
        )
    options = document_options(options)
    _resolve_quality_options(options)
    try:
        with _render_page(options, session) as (page, _reused):
            if method == "sheet.measure":
                return measure_sheet(sheet, options, page)
            result = continue_cell(
                sheet,
                options,
                page,
                page_id=str(page_id),
                cell_id=str(cell_id),
                cancelled=cancelled,
            )
    except (OSError, RenderQualityError) as exc:
        raise EngineError(str(exc), code="MARDAS-SHEET-MEASURE-FAILED") from exc
    return {"pieces": list(result.pieces), "oversized": list(result.oversized)}
