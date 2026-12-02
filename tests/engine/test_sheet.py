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
