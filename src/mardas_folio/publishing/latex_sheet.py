"""Translate shared Sheet geometry to editable XeLaTeX picture boxes."""

from __future__ import annotations

from typing import Callable

from bs4 import BeautifulSoup, Tag

from ..render_contracts import PdfOptions
from ..sheet import Sheet, SheetAppearance

SHEET_PREAMBLE = r"""
\setlength{\unitlength}{1mm}\pagestyle{empty}
\newif\ifFolioSheetFits
\newcommand{\FolioSheetMeasure}[3]{%
  \ifcsname FolioSheetBox#1\endcsname\else
    \expandafter\newsavebox\csname FolioSheetBox#1\endcsname
  \fi
  \expandafter\sbox\csname FolioSheetBox#1\endcsname{%
    \begin{minipage}{#2mm}\sloppy\csname FolioSheetContent#1\endcsname\end{minipage}}%
  \ifdim\dimexpr\ht\csname FolioSheetBox#1\endcsname+\dp\csname FolioSheetBox#1\endcsname\relax>#3mm
    \FolioSheetFitsfalse
  \fi}
\newcommand{\FolioSheetBox}[1]{\expandafter\usebox\csname FolioSheetBox#1\endcsname}
""".strip()


def _mm(number: float) -> str:
    return f"{number:.6f}".rstrip("0").rstrip(".")


def _axis(length: float, gap: float, weights: tuple[float, ...]) -> tuple[float, ...]:
    available = length - gap * (len(weights) - 1)
    total = sum(weights)
    return tuple(available * weight / total for weight in weights)


def _position(index: int, span: int, lengths: tuple[float, ...], gap: float) -> tuple[float, float]:
    return sum(lengths[:index]) + index * gap, sum(lengths[index : index + span]) + (span - 1) * gap


def _style(appearance: SheetAppearance, options: PdfOptions) -> str:
    size = appearance.font_size_pt or options.body_size_pt
    leading = appearance.line_height or options.body_leading
    align = appearance.align or options.paragraph_align
    rtl = appearance.direction == "rtl" or (
        appearance.direction in (None, "auto") and options.document_direction == "rtl"
    )
    commands = {
        "start": r"\raggedleft" if rtl else r"\raggedright",
        "end": r"\raggedright" if rtl else r"\raggedleft",
        "center": r"\centering",
        "justify": "",
    }
    return rf"\fontsize{{{size:g}bp}}{{{size * leading:g}bp}}\selectfont{commands[align]}"


def build_sheet_pages(
    sheet: Sheet, soup: BeautifulSoup, options: PdfOptions, render_node: Callable[[object], str]
) -> str:
    """Place measured cells on each physical page, with a content-preserving fallback."""
    pages = soup.find_all("section", class_="folio-sheet-page", recursive=False)
    lines: list[str] = []
    for index, (page, element) in enumerate(zip(sheet.pages, pages, strict=True), start=1):
        layout = sheet.layout_for(page)
        page_width, page_height = layout.dimensions_mm
        content_width = page_width - 2 * layout.margin_mm
        # Leave space for TeX's paragraph baseline without shifting grid tracks.
        content_height = page_height - 2 * layout.margin_mm - 0.4
        title = element.find("h2", class_="folio-sheet-page-title", recursive=False)
        title_height = min(14.0, content_height / 3) if isinstance(title, Tag) else 0.0
        columns = _axis(content_width, layout.gap_mm, layout.columns)
        rows = _axis(content_height - title_height, layout.gap_mm, layout.rows)
        lines.extend(
            [
                f"% Sheet page {index}",
                # geometry cannot change the paper size after loading, so the text area is spelled out
                # and XeTeX takes the physical page box from \pdfpagewidth/\pdfpageheight at shipout.
                rf"\newgeometry{{textwidth={_mm(page_width - 2 * layout.margin_mm)}mm,"
                rf"textheight={_mm(page_height - 2 * layout.margin_mm)}mm,"
                rf"left={_mm(layout.margin_mm)}mm,top={_mm(layout.margin_mm)}mm,nohead,nofoot}}",
                rf"\setlength{{\pdfpagewidth}}{{{_mm(page_width)}mm}}",
                rf"\setlength{{\pdfpageheight}}{{{_mm(page_height)}mm}}",
                r"\FolioSheetFitstrue",
            ]
        )
        positions: list[str] = []
        fallback: list[str] = []

        def place(
            slot: int,
            text: str,
            *,
            style: str,
            left: float,
            top: float,
            width: float,
            height: float,
            padding: float,
            vertical: str,
        ) -> None:
            name = rf"\csname FolioSheetContent{slot}\endcsname"
            lines.append(
                rf"\expandafter\def{name}{{\begingroup{style}"
                + "\n"
                + text.strip()
                + "\n\\par\\endgroup}"
            )
            fallback.append(name + r"\par\medskip")
            text_width, text_height = width - 2 * padding, height - 2 * padding
            if text_width <= 0.5 or text_height <= 0.5:
                lines.append(r"\FolioSheetFitsfalse")
                return
            lines.append(
                rf"\FolioSheetMeasure{{{slot}}}{{{_mm(text_width)}}}{{{_mm(text_height)}}}"
            )
            offset, alignment = {
                "start": (padding, "lt"),
                "center": (height / 2, "l"),
                "end": (height - padding, "lb"),
            }[vertical]
            positions.append(
                rf"\put({_mm(left + padding)},{_mm(-(top + offset))}){{\makebox(0,0)[{alignment}]{{\FolioSheetBox{{{slot}}}}}}}"
            )

        if isinstance(title, Tag):
            place(
                0,
                render_node(title),
                style="",
                left=0,
                top=0,
                width=content_width,
                height=title_height,
                padding=0,
                vertical="start",
            )
        grid = element.find("div", class_="folio-sheet-grid", recursive=False)
        assert isinstance(grid, Tag)
        cells = grid.find_all("div", class_="folio-sheet-cell", recursive=False)
        for slot, (cell, cell_tag) in enumerate(zip(page.cells, cells, strict=True), start=1):
            left, width = _position(cell.column, cell.column_span, columns, layout.gap_mm)
            top, height = _position(cell.row, cell.row_span, rows, layout.gap_mm)
            top += title_height
            appearance = sheet.appearance_for(cell)
            lines.append(
                f"% Cell {cell.id} at row {cell.row}, column {cell.column}, spans {cell.row_span} x {cell.column_span}"
            )
            cell_content = cell_tag.find("div", class_="folio-sheet-cell-content", recursive=False)
            place(
                slot,
                render_node(cell_content),
                style=_style(appearance, options),
                left=left,
                top=top,
                width=width,
                height=height,
                padding=appearance.padding_mm if appearance.padding_mm is not None else 1.5,
                vertical=appearance.vertical_align or "start",
            )
            if appearance.border and width > 0 and height > 0:
                positions.append(
                    rf"\put({_mm(left)},{_mm(-(top + height))}){{\framebox({_mm(width)},{_mm(height)}){{}}}}"
                )
        lines.extend(
            [
                r"\ifFolioSheetFits",
                rf"\noindent\begin{{picture}}({_mm(content_width)},{_mm(content_height)})(0,{_mm(-content_height)})",
                *positions,
                r"\end{picture}\par",
                r"\else",
                rf"\PackageWarningNoLine{{mardas-folio}}{{Sheet page {index} exceeds its grid. Content flows in reading order}}",
                *fallback,
                r"\fi",
                r"\clearpage",
                "",
            ]
        )
    return "\n".join(lines)
