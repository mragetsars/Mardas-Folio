"""The canonical Sheet template set by the native typesetter, with fictional content only."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from mardas_folio.publishing.sheet_measure import plan_sheet
from mardas_folio.render_contracts import PdfOptions
from mardas_folio.sheet import SHEET_TYPE, SheetSourceError, parse_sheet
from mardas_folio.typeset.canvas import Page
from mardas_folio.typeset.paragraph import Composer, TextStyle
from mardas_folio.typeset.sheet import measure_plan, span, tracks
from mardas_folio.typeset.theme import MM


def _sheet(cells: list[dict], *, layout: dict | None = None, appearance: dict | None = None):
    return parse_sheet(
        json.dumps(
            {
                "type": SHEET_TYPE,
                "version": 1,
                "id": "sample",
                "title": "Sample",
                "layout": layout
                or {"page_size": "A5", "margin_mm": 10, "gap_mm": 4, "rows": [1], "columns": [1]},
                "appearance": {"font_size_pt": 10, "padding_mm": 2, "border": True}
                | (appearance or {}),
                "pages": [{"id": "one", "cells": cells}],
            },
            ensure_ascii=False,
        )
    )


def _plan(sheet):
    return plan_sheet(sheet, PdfOptions(Path("sample.sheet.json"), Path("sample.pdf")))


def _drawn(sheet):
    """The plan, and for each page its drawing operations and its cells' fits."""
    plan = _plan(sheet)
    pages = []
    for index, placed in enumerate(plan.pages):
        page = Page(placed.theme.page_width, placed.theme.page_height)
        fits = {cell.id: (cell, fitted) for cell, fitted in plan.draw(index, page)}
        pages.append((page, fits))
    return plan, pages


def _runs(page: Page) -> list[tuple[float, float, float, str]]:
    """(left, right, baseline, text) of every visible run."""
    found = []
    for op in page.ops:
        if op[0] == "text" and op[3].text.strip():
            run = op[3]
            width = sum(glyph.advance for glyph in run.glyphs) * run.size / run.face.upem
            found.append((op[1], op[1] + width, op[2], run.text))
    return found


def _find(runs, text: str):
    return next(item for item in runs if text in item[3])


def test_tracks_share_the_area_by_weight_after_the_gaps() -> None:
    grid = tracks((1, 3), 108, 8)
    assert grid == [(0, 25), (33, 75)]
    assert span(grid, 0, 2) == (0, 108) and span(grid, 1, 1) == (33, 75)


def test_cells_fill_their_weighted_areas_in_either_direction() -> None:
    sheet = _sheet(
        [
            {"id": "left", "markdown": "Alpha words"},
            {"id": "right", "column": 1, "markdown": "Beta words", "appearance": {"align": "end"}},
            {"id": "persian", "row": 1, "column_span": 2, "markdown": "متن نمونه فارسی"},
        ],
        layout={
            "page_size": "A5",
            "margin_mm": 10,
            "gap_mm": 4,
            "rows": [1, 1],
            "columns": [1, 3],
        },
    )
    plan, [(page, fits)] = _drawn(sheet)
    theme = plan.pages[0].theme
    left, right, persian = fits["left"][0], fits["right"][0], fits["persian"][0]
    margin, gap = 10 * MM, 4 * MM
    assert left.left == pytest.approx(margin) and left.width == pytest.approx(
        (theme.content_width - gap) / 4
    )
    assert right.left == pytest.approx(margin + left.width + gap)
    assert persian.width == pytest.approx(theme.content_width) and persian.direction == "rtl"
    runs = _runs(page)
    assert _find(runs, "Alpha")[0] == pytest.approx(left.left + 2 * MM, abs=0.5)
    # End alignment ends the line at the cell's inner edge; Persian starts from that edge.
    upper = [item for item in runs if item[2] < persian.top]
    assert max(item[1] for item in upper if item[0] >= right.left) == pytest.approx(
        right.left + right.width - 2 * MM, abs=0.5
    )
    assert max(item[1] for item in runs if item[2] > persian.top) == pytest.approx(
        persian.left + persian.width - 2 * MM, abs=0.5
    )
    # Each bordered cell is outlined exactly on its grid area.
    boxes = [op for op in page.ops if op[0] == "rect"]
    assert len(boxes) == 3


def test_vertical_alignment_and_a_centred_heading() -> None:
    sheet = _sheet(
        [
            {
                "id": "centre",
                "markdown": "## Middle\n\nOne short line.",
                "appearance": {"align": "center", "vertical_align": "center"},
            }
        ]
    )
    _, [(page, fits)] = _drawn(sheet)
    cell, fitted = fits["centre"]
    runs = _runs(page)
    heading = _find(runs, "Middle")
    middle = cell.left + cell.width / 2
    assert (heading[0] + heading[1]) / 2 == pytest.approx(middle, abs=0.5)
    # The content block sits in the middle of the cell's height.
    top = cell.top + cell.pad + (cell.inner_height - fitted.layout.height) / 2
    assert top > cell.top + cell.height / 3
    assert heading[2] > top and _find(runs, "short")[2] < cell.top + cell.height * 2 / 3


def test_a_crowded_cell_shrinks_to_its_floor_and_the_check_agrees() -> None:
    crowded = "\n\n".join(f"Paragraph {n} with a few words of text." for n in range(12))
    cells = [{"id": "notes", "markdown": crowded, "appearance": {"min_font_size_pt": 8}}]
    layout = {"page_size": "74mm 105mm", "margin_mm": 6, "gap_mm": 2, "rows": [1], "columns": [1]}
    plan = _plan(_sheet(cells, layout=layout))
    (report,) = measure_plan(plan)
    assert report["overflow"] and report["fill"] > 1 and report["fits"]
    assert 8 <= report["fitted_pt"] < report["base_pt"] == 10

    _, [(_, fits)] = _drawn(_sheet(cells, layout=layout))
    assert round(fits["notes"][1].font, 2) == report["fitted_pt"]

    fixed = [{**cells[0], "appearance": {"fit": "none"}}]
    (report,) = measure_plan(_plan(_sheet(fixed, layout=layout)))
    assert report["overflow"] and not report["fits"] and report["fitted_pt"] == 10
    with pytest.raises(SheetSourceError) as error:
        _drawn(_sheet(fixed, layout=layout))
    assert error.value.code == "MARDAS-SHEET-OVERFLOW"


def test_a_persian_line_is_as_tall_as_its_own_leading() -> None:
    composer = Composer()
    style = TextStyle(family="IBM Plex Sans", rtl_family="Vazirmatn", size=10.0)
    for text, direction in (("متن نمونه فارسی", "rtl"), ("Sample words", "ltr")):
        paragraph = composer.compose(
            [(text, style)],
            200.0,
            direction=direction,
            align="start",
            line_height=1.4,
            base_style=style,
        )
        (line,) = paragraph.lines
        assert line.ascent + line.descent == pytest.approx(14.0)


def test_full_page_grid_counts_empty_slots_once_and_respects_spans() -> None:
    sheet = _sheet(
        [{"id": "merged", "row": 0, "column": 0, "column_span": 2, "markdown": "Wide"}],
        layout={"rows": [1, 1], "columns": [1, 1]},
    )
    grid = _plan(sheet).pages[0]
    assert sheet.empty_slots(sheet.pages[0]) == [(1, 0), (1, 1)]
    assert len(grid.cells) == 1
    assert (grid.cells[0].left, grid.cells[0].top) == (0, 0)
    assert grid.cells[0].width == pytest.approx(grid.theme.page_width)
    assert len(grid.empty_boxes) == 2
    x, y, w, h = grid.empty_boxes[-1]
    assert x + w == pytest.approx(grid.theme.page_width)
    assert y + h == pytest.approx(grid.theme.page_height)
