"""Compose independent Markdown cells into ordered, physical Sheet pages."""

from __future__ import annotations

import html
from pathlib import Path
from typing import TYPE_CHECKING

from ..diagnostics import Diagnostic
from ..markdown import MarkdownInputError, MarkdownRenderResult, render_markdown_text
from ..markup.fragments import namespace_fragment_ids
from ..render_contracts import PdfOptions, RenderCancelledError
from ..sheet import (
    DEFAULT_MIN_FONT_PT,
    SHEET_EXTENSION,
    Sheet,
    SheetAppearance,
    SheetSourceError,
)

if TYPE_CHECKING:
    from playwright.sync_api import Page

_MAX_COMPOSITION_CHARS = 48 * 1024 * 1024
# Chromium draws the page footer's rule about 9.9 mm above the paper's bottom edge,
# whatever the page margin, and the grid ends 0.4 mm inside that margin. Below this
# bottom margin the footer would be printed over the bottom row of cells.
SHEET_FOOTER_MIN_MARGIN_MM = 9.5
_SHEET_CSS = """
.folio-sheet-page {
  box-sizing: border-box;
  inline-size: min(100%, var(--sheet-content-width));
  margin: 0 auto;
  overflow-wrap: anywhere;
}
.folio-sheet-page-title { margin: 0 0 3mm; }
.folio-sheet-page-title a { color: inherit; text-decoration: none; }
.folio-sheet-grid {
  direction: ltr;
  display: grid;
  grid-template-columns: var(--sheet-columns);
  gap: var(--sheet-gap);
  min-inline-size: 0;
  min-block-size: 0;
}
.folio-sheet-cell {
  box-sizing: border-box;
  min-inline-size: 0;
  min-block-size: 0;
  padding: var(--sheet-padding, 1.5mm);
  border: var(--sheet-border, none);
  display: flex;
  flex-direction: column;
  justify-content: safe var(--sheet-vertical-align, start);
  text-align: var(--sheet-align, var(--sheet-default-align));
  font-size: var(--sheet-font-size, var(--sheet-default-font-size));
  line-height: var(--sheet-line-height, var(--sheet-default-line-height));
}
.folio-sheet-cell-content { display: flow-root; flex: none; min-inline-size: 0; }
.folio-sheet-cell-content :is(h1, h2, h3, h4, h5, h6) {
  margin-block: 0.6em 0.3em;
  line-height: 1.2;
}
.folio-sheet-cell-content h1 { font-size: 1.55em; }
.folio-sheet-cell-content h2 { font-size: 1.35em; }
.folio-sheet-cell-content h3 { font-size: 1.15em; }
.folio-sheet-cell-content :is(h4, h5, h6) { font-size: 1em; }
.folio-sheet-cell-content > :first-child { margin-block-start: 0; }
.folio-sheet-cell-content > :last-child { margin-block-end: 0; }
body .md2pdf-document .md2pdf-article .folio-sheet-cell :is(p, li) {
  font-size: var(--sheet-font-size, var(--sheet-default-font-size));
  line-height: var(--sheet-line-height, var(--sheet-default-line-height));
  text-align: var(--sheet-align, var(--sheet-default-align));
}
/* A heading follows its cell's alignment, as it does on the editor's page. Centred or
   end-aligned, it leaves out the marker some styles hang at its start edge. */
body .md2pdf-document .md2pdf-article .folio-sheet-cell :is(h1, h2, h3, h4, h5, h6) {
  text-align: var(--sheet-align, var(--sheet-default-align));
}
.folio-sheet-cell:is([data-align="center"], [data-align="end"]) .folio-sheet-cell-content h2 {
  padding-inline-start: 0;
}
.folio-sheet-cell:is([data-align="center"], [data-align="end"]) .folio-sheet-cell-content h2::before {
  display: none;
}
.folio-sheet-cell .table-wrap { min-inline-size: 0; max-inline-size: 100%; }
@media screen {
  .folio-sheet-page { padding: clamp(8px, 2vw, 20px); }
  .folio-sheet-page + .folio-sheet-page { margin-block-start: 1rem; }
}
@media screen and (max-width: 42rem) {
  .folio-sheet-grid { display: block; }
  .folio-sheet-cell + .folio-sheet-cell { margin-block-start: var(--sheet-gap); }
}
@media print {
  .folio-sheet-cell { container-type: size; }
  .folio-sheet-cell-content :is(img, svg) {
    max-inline-size: 100%;
    max-block-size: calc(100cqh * var(--sheet-visual-scale, 1));
    object-fit: contain;
  }
  .folio-sheet-page {
    display: flex;
    flex-direction: column;
    inline-size: var(--sheet-content-width);
    block-size: var(--sheet-content-height);
    break-inside: avoid;
  }
  .folio-sheet-page + .folio-sheet-page { break-before: page; }
  .folio-sheet-page-title { flex: none; }
  .folio-sheet-grid { flex: 1 1 0; grid-template-rows: var(--sheet-rows); }
}
"""

_SHEET_FIT = """
() => {
  const slop = 1;
  const exceeds = cell => cell.scrollHeight > cell.clientHeight + slop ||
    cell.scrollWidth > cell.clientWidth + slop ||
    Array.from(cell.querySelectorAll('.table-wrap, .code-block, pre, mjx-container'))
      .some(node => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + slop);
  const adjustments = [];
  for (const [pageIndex, page] of Array.from(document.querySelectorAll('.folio-sheet-page')).entries()) {
    for (const cell of page.querySelectorAll('.folio-sheet-cell')) {
      if (cell.dataset.fit !== 'shrink' || !exceeds(cell)) continue;
      const base = parseFloat(getComputedStyle(cell).fontSize) * 0.75;
      const floor = Math.min(base, Number(cell.dataset.minFont) || base);
      const apply = scale => {
        cell.style.setProperty('--sheet-font-size', Math.max(floor, base * scale).toFixed(2) + 'pt');
        cell.style.setProperty('--sheet-visual-scale', scale.toFixed(3));
      };
      let low = 0.3, high = 1;
      apply(low);
      if (exceeds(cell)) continue;
      for (let step = 0; step < 9; step += 1) {
        const middle = (low + high) / 2;
        apply(middle);
        if (exceeds(cell)) high = middle; else low = middle;
      }
      apply(low);
      adjustments.push({
        page: pageIndex,
        cell: cell.dataset.sheetCell,
        from: Number(base.toFixed(2)),
        to: Number(Math.max(floor, base * low).toFixed(2)),
        visuals: Number(low.toFixed(3)),
      });
    }
  }
  return adjustments;
}
"""

_SHEET_OVERFLOW = """
() => {
  const slop = 1;
  const tooLarge = element => element.scrollHeight > element.clientHeight + slop ||
    element.scrollWidth > element.clientWidth + slop;
  const overflows = [];
  for (const [pageIndex, page] of Array.from(document.querySelectorAll('.folio-sheet-page')).entries()) {
    const cells = page.querySelectorAll('.folio-sheet-cell');
    for (const [cellIndex, cell] of Array.from(cells).entries()) {
      const clipped = Array.from(cell.querySelectorAll('.table-wrap, .code-block, pre, mjx-container'))
        .some(node => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + slop);
      if (tooLarge(cell) || clipped) overflows.push([pageIndex, cellIndex]);
    }
    if (tooLarge(page) && !overflows.some(([index]) => index === pageIndex)) {
      overflows.push([pageIndex, null]);
    }
  }
  return overflows;
}
"""


def _tracks(weights: tuple[float, ...]) -> str:
    return " ".join(f"minmax(0, {weight:g}fr)" for weight in weights)


def _cell_style(appearance: SheetAppearance) -> str:
    declarations = []
    for value, name, unit in (
        (appearance.font_size_pt, "font-size", "pt"),
        (appearance.line_height, "line-height", ""),
        (appearance.padding_mm, "padding", "mm"),
    ):
        if value is not None:
            declarations.append(f"--sheet-{name}:{value:g}{unit}")
    if appearance.align is not None:
        declarations.append(f"--sheet-align:{appearance.align}")
    if appearance.vertical_align is not None:
        declarations.append(f"--sheet-vertical-align:{appearance.vertical_align}")
    if appearance.border is not None:
        border = "1px solid var(--line, currentColor)" if appearance.border else "none"
        declarations.append(f"--sheet-border:{border}")
    return ";".join(declarations)


def _title(sheet: Sheet, source: Path) -> str:
    name = source.name
    fallback = (
        name[: -len(SHEET_EXTENSION)] if name.casefold().endswith(SHEET_EXTENSION) else source.stem
    )
    return sheet.title.strip() or fallback or "Sheet"


def compose_sheet(sheet: Sheet, options: PdfOptions) -> MarkdownRenderResult:
    """Use the shared Markdown and resource boundary for every independently authored cell."""
    page_html: list[str] = []
    diagnostics: list[Diagnostic] = []
    entries: list[tuple[int, str, str, str]] = []
    assets: set[Path] = set()
    bibliography_sources: set[Path] = set()
    pygments: dict[str, None] = {}
    rules: list[str] = [_SHEET_CSS]
    remaining = _MAX_COMPOSITION_CHARS
    language = options.document_language or sheet.language
    source = Path(options.input_path).expanduser().resolve(strict=False)
    narrow_pages: list[int] = []
    for page_index, page in enumerate(sheet.pages):
        layout = sheet.layout_for(page)
        width, height = layout.dimensions_mm
        if layout.margin_mm < SHEET_FOOTER_MIN_MARGIN_MM:
            narrow_pages.append(page_index + 1)
        page_name = f"folio-sheet-{page_index}"
        rules.append(
            f"@page {page_name} {{ size: {width:g}mm {height:g}mm; margin: {layout.margin_mm:g}mm; }}"
        )
        # Chromium floors the printable area to a device pixel before pagination.
        # A sub-millimetre guard keeps the outer box within that physical page.
        content_width = width - 2 * layout.margin_mm - 0.4
        content_height = height - 2 * layout.margin_mm - 0.4
        style = (
            f"page:{page_name};--sheet-content-width:{content_width:g}mm;"
            f"--sheet-content-height:{content_height:g}mm;--sheet-gap:{layout.gap_mm:g}mm;"
            f"--sheet-rows:{_tracks(layout.rows)};--sheet-columns:{_tracks(layout.columns)};"
            f"--sheet-default-font-size:{options.body_size_pt:g}pt;"
            f"--sheet-default-line-height:{options.body_leading:g};"
            f"--sheet-default-align:{options.paragraph_align}"
        )
        title_html = ""
        if page.title.strip():
            heading_id = f"folio-sheet-page-{page.id}"
            safe_title = html.escape(page.title)
            title_html = (
                f'<h2 id="{heading_id}" class="folio-sheet-page-title" dir="auto">'
                f'<a href="#{heading_id}">{safe_title}</a></h2>'
            )
            entries.append((1, page.title, heading_id, safe_title))
        cell_html: list[str] = []
        for cell_index, cell in enumerate(page.cells):
            if options.cancelled is not None and options.cancelled():
                raise RenderCancelledError("Sheet rendering was cancelled.")
            path = f"Sheet.pages[{page_index}].cells[{cell_index}]"
            try:
                result = render_markdown_text(
                    cell.markdown,
                    source_path=source,
                    document_root=source.parent,
                    appearance_style=options.style,
                    appearance_mode=options.mode,
                    language=language,
                    allow_remote_images=options.allow_remote_assets,
                    max_embedded_image_chars=remaining,
                    references_enabled=options.references_enabled,
                    citations_enabled=options.citations_enabled,
                    bibliography_sources=options.bibliography_sources or None,
                    citation_style=options.citation_style,
                )
            except MarkdownInputError as exc:
                raise SheetSourceError(f"{path}.markdown", str(exc)) from exc
            fragments = result.reference_lists_html + result.body_html + result.bibliography_html
            remaining -= len(fragments)
            if remaining < 0:
                raise SheetSourceError(
                    path, "rendered content exceeds the Sheet publication size limit."
                )
            prefix = f"folio-sheet-cell-{len(cell.id)}-{cell.id}-"
            fragment, ids = namespace_fragment_ids(fragments, prefix)
            entries.extend(
                (min(level + 1, 6), title, ids.get(heading_id, prefix + heading_id), label)
                for level, title, heading_id, label in result.toc_entries
            )
            assets.update(result.source_assets)
            bibliography_sources.update(result.bibliography_sources)
            pygments[result.pygments_css] = None
            diagnostics.extend(
                Diagnostic(
                    item.code,
                    item.severity,
                    f"{path}: {item.message}",
                    item.path,
                    item.line,
                    item.column,
                    item.hint,
                )
                for item in result.diagnostics
            )
            appearance = sheet.appearance_for(cell, page)
            fit = appearance.fit or "shrink"
            minimum = appearance.min_font_size_pt or DEFAULT_MIN_FONT_PT
            position = (
                f"grid-row:{cell.row + 1}/span {cell.row_span};"
                f"grid-column:{cell.column + 1}/span {cell.column_span};"
            )
            align = f' data-align="{appearance.align}"' if appearance.align else ""
            cell_html.append(
                f'<div class="folio-sheet-cell" data-sheet-cell="{cell.id}"{align} '
                f'data-row="{cell.row}" data-column="{cell.column}" '
                f'data-row-span="{cell.row_span}" data-column-span="{cell.column_span}" '
                f'data-fit="{fit}" data-min-font="{minimum:g}" '
                f'dir="{appearance.direction or "auto"}" style="{position}{_cell_style(appearance)}">'
                f'<div class="folio-sheet-cell-content">{fragment}</div></div>'
            )
        page_html.append(
            f'<section class="folio-sheet-page" data-sheet-page="{page.id}" style="{style}">'
            f'{title_html}<div class="folio-sheet-grid">{"".join(cell_html)}</div></section>'
        )
    title = _title(sheet, source)
    metadata = {"title": title}
    if language:
        metadata["lang"] = language
    # The grid is drawn where the author placed it; the page footer gives way instead.
    page_numbers = ""
    if narrow_pages and not options.no_header_footer:
        page_numbers = "never"
        listed = ", ".join(str(number) for number in narrow_pages)
        diagnostics.append(
            Diagnostic(
                "MARDAS-W620",
                "warning",
                f"Page numbers are left out: the page footer needs a bottom margin of at least "
                f"{SHEET_FOOTER_MIN_MARGIN_MM:g} mm, and Sheet page{'s' if len(narrow_pages) > 1 else ''} "
                f"{listed} {'have' if len(narrow_pages) > 1 else 'has'} less.",
                hint=f"Give every page a margin of {SHEET_FOOTER_MIN_MARGIN_MM:g} mm or more "
                "to print page numbers.",
            )
        )
    return MarkdownRenderResult(
        body_html="\n".join(page_html),
        title=title,
        metadata=metadata,
        pygments_css="\n".join(pygments),
        toc_entries=entries,
        diagnostics=tuple(diagnostics),
        source_assets=tuple(sorted(assets)),
        bibliography_sources=tuple(sorted(bibliography_sources)),
        publication_css="\n".join(rules),
        sheet=sheet,
        page_numbers=page_numbers,
    )


def fit_sheet_cells(page: Page) -> list[dict[str, float | int | str]]:
    """Shrink overflowing cells that allow it, never below their readable minimum."""
    return page.evaluate(_SHEET_FIT)


def validate_sheet_fit(page: Page) -> None:
    """Reject visible print overflow using Chromium's final font and math layout."""
    overflows: list[tuple[int, int | None]] = page.evaluate(_SHEET_OVERFLOW)
    if overflows:
        page_index, cell_index = overflows[0]
        field = f"Sheet.pages[{page_index}]"
        item = f"Page {page_index + 1}"
        if cell_index is not None:
            field += f".cells[{cell_index}]"
            item += f", cell {cell_index + 1}"
        raise SheetSourceError(
            field,
            f"{item} exceeds its print area. Make more room in the grid, shorten the content, "
            "or move a cell to another page.",
            code="MARDAS-SHEET-OVERFLOW",
        )
