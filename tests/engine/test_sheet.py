from __future__ import annotations

import json
import os
from pathlib import Path

import pytest
from bs4 import BeautifulSoup
from pypdf import PdfReader

from mardas_folio.publishing.sheet_composition import compose_sheet
from mardas_folio.renderer import PdfOptions, build_html, convert_render_result
from mardas_folio.sheet import SHEET_TYPE, SheetSourceError, new_sheet, parse_sheet

_HEADING = "# Constants\n\n[Jump](#constants)\n\n$E=mc^2$"


def _source() -> dict:
    return {
        "type": SHEET_TYPE,
        "version": 1,
        "id": "reference",
        "title": "راهنمای Reference",
        "language": "fa-IR",
        "layout": {"page_size": "A4 landscape", "rows": [1, 2], "columns": [1, 2]},
        "appearance": {"border": True, "font_size_pt": 10},
        "pages": [
            {
                "id": "reference-one",
                "title": "Quick Reference",
                "cells": [
                    {"id": "wide", "column_span": 2, "markdown": _HEADING},
                    {
                        "id": "short",
                        "row": 1,
                        "markdown": "یادداشت فارسی\n\n```python\nprint(7)\n```",
                        "appearance": {"border": False, "direction": "rtl"},
                    },
                    {
                        "id": "subjects",
                        "row": 1,
                        "column": 1,
                        "markdown": (
                            "# Constants\n\n[Jump](#constants)\n\n"
                            "| Term | Value |\n|---|---|\n| Speed | 7 |\n\n"
                            "```mermaid\nflowchart LR\nA --> B\n```"
                        ),
                    },
                ],
            },
            {
                "id": "reference-two",
                "layout": {"page_size": "120mm 200mm", "columns": [1]},
                "cells": [{"id": "summary", "markdown": "Summary on the next page."}],
            },
        ],
    }


def _options(tmp_path: Path) -> PdfOptions:
    return PdfOptions(
        input_path=tmp_path / "reference.sheet.json",
        output_path=tmp_path / "reference.pdf",
        cover=False,
    )


def test_sheet_source_round_trip_preserves_unicode_order_spans_and_overrides():
    source = _source()
    sheet = parse_sheet(json.dumps(source))
    assert sheet.layout_for(sheet.pages[0]).dimensions_mm == (297, 210)
    assert sheet.layout_for(sheet.pages[1]).dimensions_mm == (120, 200)
    assert sheet.layout_for(sheet.pages[1]).rows == (1, 2)
    assert [cell.id for cell in sheet.pages[0].cells] == ["wide", "short", "subjects"]
    assert sheet.pages[0].cells[0].column_span == 2
    style = sheet.appearance_for(sheet.pages[0].cells[1])
    assert style.font_size_pt == 10
    assert style.border is False
    assert style.direction == "rtl"
    encoded = sheet.to_json()
    assert "یادداشت فارسی" in encoded
    assert parse_sheet(encoded) == sheet
    assert parse_sheet(encoded).to_json() == encoded
    created = new_sheet("عنوان")
    assert parse_sheet(created.to_json()) == created


def test_sheet_rejects_unknown_versions_and_invalid_geometry_without_rewriting_source():
    source = _source()
    source["version"] = True
    with pytest.raises(SheetSourceError) as error:
        parse_sheet(json.dumps(source))
    assert error.value.code == "MARDAS-SHEET-VERSION"

    source["version"] = 1
    source["layout"]["columns"] = [1]
    with pytest.raises(SheetSourceError, match="outside the page grid"):
        parse_sheet(json.dumps(source))
    assert source["pages"][0]["cells"][0]["markdown"] == _HEADING

    source["layout"]["columns"] = [1, 1]
    source["pages"][0]["cells"][1]["row"] = 0
    with pytest.raises(SheetSourceError, match="overlaps another cell"):
        parse_sheet(json.dumps(source))

    source["pages"][0]["cells"][1]["row"] = 1
    source["pages"][1]["cells"][0]["id"] = "wide"
    with pytest.raises(SheetSourceError, match="cell identifiers must be unique"):
        parse_sheet(json.dumps(source))

    with pytest.raises(SheetSourceError, match="duplicate field"):
        parse_sheet('{"type":"mardas-folio-sheet","version":1,"version":2}')


def test_sheet_html_keeps_independent_markdown_cells_in_reading_order(tmp_path):
    source = _source()
    source["pages"][0]["cells"][1]["markdown"] += "\n\n<script>unsafe()</script>"
    sheet = parse_sheet(json.dumps(source))
    options = _options(tmp_path)
    result = compose_sheet(sheet, options)
    document = BeautifulSoup(build_html(result, options), "html.parser")
    cells = document.select("[data-sheet-cell]")
    assert [cell["data-sheet-cell"] for cell in cells] == ["wide", "short", "subjects", "summary"]
    assert cells[0]["data-column-span"] == "2"
    assert cells[1]["dir"] == "rtl"
    assert cells[1].select_one(".code-block") is not None
    assert cells[1].select_one("script") is None
    assert cells[2].select_one("table") is not None
    assert cells[2].select_one(".mermaid-diagram svg") is not None
    wide_id = cells[0].select_one("h1")["id"]
    subjects_id = cells[2].select_one("h1")["id"]
    assert wide_id != subjects_id
    for cell, heading_id in ((cells[0], wide_id), (cells[2], subjects_id)):
        assert cell.find("a", string="Jump")["href"] == f"#{heading_id}"


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium PDF output smoke tests",
)
def test_sheet_pdf_has_the_declared_mixed_page_sizes_and_searchable_content(tmp_path):
    sheet = parse_sheet(json.dumps(_source()))
    options = _options(tmp_path)
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    convert_render_result(compose_sheet(sheet, options), options)
    rendered = PdfReader(options.output_path)
    assert len(rendered.pages) == 2
    for page, size in zip(rendered.pages, [(297, 210), (120, 200)], strict=True):
        geometry = (float(page.mediabox.width), float(page.mediabox.height))
        assert geometry == pytest.approx(tuple(mm * 72 / 25.4 for mm in size), abs=1)
    first, second = [page.extract_text() for page in rendered.pages]
    assert "Constants" in first
    assert "Speed" in first
    assert "Summary on the next page." in second


def test_sheet_leaves_page_numbers_out_when_a_bottom_margin_is_too_narrow_for_the_footer(
    tmp_path,
):
    options = _options(tmp_path)
    source = _source()
    result = compose_sheet(parse_sheet(json.dumps(source)), options)
    assert result.page_numbers == ""
    assert not [item for item in result.diagnostics if item.code == "MARDAS-W620"]

    source["pages"][1]["layout"]["margin_mm"] = 8
    result = compose_sheet(parse_sheet(json.dumps(source)), options)
    assert result.page_numbers == "never"
    [warning] = [item for item in result.diagnostics if item.code == "MARDAS-W620"]
    assert warning.severity == "warning"
    assert "Sheet page 2 has less" in warning.message

    options.no_header_footer = True
    result = compose_sheet(parse_sheet(json.dumps(source)), options)
    assert result.page_numbers == ""
    assert not [item for item in result.diagnostics if item.code == "MARDAS-W620"]


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium PDF output smoke tests",
)
def test_sheet_pdf_never_prints_the_footer_over_a_narrow_bottom_margin(tmp_path):
    source = _source()
    source["language"] = "en"
    options = _options(tmp_path)
    sheet = parse_sheet(json.dumps(source))
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    convert_render_result(compose_sheet(sheet, options), options)
    assert "Page 1/2" in PdfReader(options.output_path).pages[0].extract_text()

    source["pages"][1]["layout"]["margin_mm"] = 6
    sheet = parse_sheet(json.dumps(source))
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    convert_render_result(compose_sheet(sheet, options), options)
    assert "Page 1/2" not in PdfReader(options.output_path).pages[0].extract_text()


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium PDF output smoke tests",
)
def test_sheet_pdf_rendered_overflow_preserves_the_previous_artifact(tmp_path):
    source = _source()
    source["pages"][0]["cells"][0]["markdown"] += "\n\nAn overflowing paragraph." * 200
    sheet = parse_sheet(json.dumps(source))
    options = _options(tmp_path)
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    previous = b"Previous artifact"
    options.output_path.write_bytes(previous)
    with pytest.raises(SheetSourceError) as error:
        convert_render_result(compose_sheet(sheet, options), options)
    assert error.value.code == "MARDAS-SHEET-OVERFLOW"
    assert error.value.details["field"] == "Sheet.pages[0].cells[0]"
    assert options.output_path.read_bytes() == previous


def test_sheet_appearance_inherits_from_sheet_then_page_then_cell_and_resets_by_omission():
    source = _source()
    source["appearance"] = {"font_size_pt": 10, "border": True, "fit": "shrink"}
    source["pages"][0]["appearance"] = {"font_size_pt": 12, "min_font_size_pt": 8}
    source["pages"][0]["cells"][1]["appearance"] = {"border": False, "fit": "none"}
    sheet = parse_sheet(json.dumps(source))
    first, second = sheet.pages
    plain = sheet.appearance_for(first.cells[0], first)
    assert (plain.font_size_pt, plain.min_font_size_pt, plain.fit, plain.border) == (
        12,
        8,
        "shrink",
        True,
    )
    own = sheet.appearance_for(first.cells[1], first)
    assert (own.fit, own.border, own.font_size_pt) == ("none", False, 12)
    # A page without its own values falls back to the shared ones; removing an override resets it.
    assert sheet.appearance_for(second.cells[0], second).font_size_pt == 10
    assert sheet.appearance_for(second.cells[0]).min_font_size_pt is None
    encoded = sheet.to_json()
    assert parse_sheet(encoded) == sheet
    assert '"min_font_size_pt": 8' in encoded


@pytest.mark.parametrize(
    ("appearance", "message"),
    [
        ({"fit": "crop"}, "must be one of shrink, none"),
        ({"min_font_size_pt": 4}, "must be a number from 5 to 36"),
        ({"min_font_size_pt": "7"}, "must be a number from 5 to 36"),
    ],
)
def test_sheet_rejects_invalid_fit_policy(appearance, message):
    source = _source()
    source["pages"][0]["cells"][0]["appearance"] = appearance
    with pytest.raises(SheetSourceError, match=message):
        parse_sheet(json.dumps(source))


def _crowded(fit: str | None, words: int = 260) -> dict:
    appearance: dict = {"font_size_pt": 12}
    if fit is not None:
        appearance["fit"] = fit
    return {
        "type": SHEET_TYPE,
        "version": 1,
        "id": "crowded",
        "title": "Crowded",
        "layout": {"page_size": "A5 landscape", "margin_mm": 8, "rows": [1], "columns": [1, 1]},
        "appearance": appearance,
        "pages": [
            {
                "id": "p",
                "cells": [
                    {"id": "text", "markdown": " ".join(f"word{index}" for index in range(words))},
                    {"id": "calm", "column": 1, "markdown": "Short."},
                ],
            }
        ],
    }


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium PDF output smoke tests",
)
@pytest.mark.parametrize("fit", [None, "shrink"])
def test_sheet_pdf_shrinks_a_crowded_cell_to_a_readable_size_and_reports_it(tmp_path, fit):
    sheet = parse_sheet(json.dumps(_crowded(fit)))
    options = _options(tmp_path)
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    convert_render_result(compose_sheet(sheet, options), options)
    rendered = PdfReader(options.output_path)
    assert len(rendered.pages) == 1
    text = rendered.pages[0].extract_text()
    assert "word0" in text and "word259" in text
    events = [event for event in options.quality_log.events if event["category"] == "sheet-fit"]
    assert [event["details"]["cell"] for event in events] == ["text"]
    assert events[0]["status"] == "warning"
    assert 7 <= events[0]["details"]["to"] < events[0]["details"]["from"] == 12


@pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium PDF output smoke tests",
)
@pytest.mark.parametrize(
    ("fit", "words"), [("none", 260), ("shrink", 4000)], ids=["opted-out", "beyond-the-minimum"]
)
def test_sheet_pdf_never_crops_when_content_cannot_fit(tmp_path, fit, words):
    sheet = parse_sheet(json.dumps(_crowded(fit, words)))
    options = _options(tmp_path)
    options.input_path.write_text(sheet.to_json(), encoding="utf-8")
    with pytest.raises(SheetSourceError) as error:
        convert_render_result(compose_sheet(sheet, options), options)
    assert error.value.code == "MARDAS-SHEET-OVERFLOW"
    assert error.value.details["field"] == "Sheet.pages[0].cells[0]"
    assert not options.output_path.exists()
