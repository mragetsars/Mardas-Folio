from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from mardas_folio.application import EngineService
from mardas_folio.engine_errors import EngineError
from mardas_folio.publishing.sheet_measure import split_points
from mardas_folio.sheet import SHEET_TYPE

_SMOKE = pytest.mark.skipif(
    os.environ.get("MARDAS_RENDER_SMOKE") != "1",
    reason="set MARDAS_RENDER_SMOKE=1 to run Chromium layout tests",
)


def _sheet(markdown: str, *, title: str = "", fit: str = "shrink") -> str:
    return json.dumps(
        {
            "type": SHEET_TYPE,
            "version": 1,
            "id": "measure",
            "title": "Measure",
            "layout": {"page_size": "A6", "rows": [1, 1], "columns": [1]},
            "appearance": {"fit": fit, "font_size_pt": 10},
            "pages": [
                {
                    "id": "first",
                    "title": title,
                    "cells": [
                        {"id": "long", "markdown": markdown},
                        {"id": "short", "row": 1, "markdown": "Short note."},
                    ],
                }
            ],
        },
        ensure_ascii=False,
    )


def _request(tmp_path: Path, method: str, content: str, **extra: str) -> dict:
    service = EngineService()
    try:
        return service.dispatch(
            method,
            {
                "input_path": str(tmp_path / "measure.sheet.json"),
                "content": content,
                "discover_config": False,
                **extra,
            },
        )
    finally:
        service.close()


def test_split_points_cut_only_between_top_level_blocks_and_list_items():
    text = (
        "# Title\n\nFirst paragraph\nstill first.\n\n- one\n- two\n  - nested\n- three\n\n"
        "```python\nx = 1\n\ny = 2\n```\n\n$$\na\n\nb\n$$\n\nLast.\n"
    )
    starts = [text[offset:].splitlines()[0] for offset in split_points(text)]
    # Nested items, the blank line inside the code block and the display math are never cut,
    # and the heading stays with the paragraph after it.
    assert starts == ["- one", "- two", "- three", "```python", "Last."]


def test_split_points_of_a_single_block_offer_no_cut():
    assert split_points("One paragraph that cannot be divided.") == []
    assert split_points("") == []


def test_continue_cell_requires_page_and_cell(tmp_path):
    with pytest.raises(EngineError) as error:
        _request(tmp_path, "sheet.continue_cell", _sheet("Text"))
    assert error.value.code == "MARDAS-INVALID-PARAMS"


@_SMOKE
def test_measure_reports_base_overflow_shrinking_and_what_still_does_not_fit(tmp_path):
    crowded = "\n\n".join(f"Paragraph {n} with a few words of text." for n in range(40))
    report = _request(tmp_path, "sheet.measure", _sheet(crowded))
    cells = {item["cell"]: item for item in report["cells"]}
    assert cells["short"]["fits"] and not cells["short"]["overflow"]
    assert cells["short"]["fill"] < 0.5
    assert cells["long"]["overflow"] and cells["long"]["fill"] > 1
    # Shrinking never goes below the readable minimum, so this much text still overflows.
    assert not cells["long"]["fits"]
    assert cells["long"]["fitted_pt"] < cells["long"]["base_pt"]
    assert report["overflowing"] == 1


@_SMOKE
@pytest.mark.parametrize("title", ["", "A page title takes room"])
def test_continue_cell_cuts_at_blocks_into_pieces_that_each_fit(tmp_path, title):
    paragraphs = [f"## Part {n}\n\nParagraph {n} " + "word " * 30 for n in range(14)]
    text = "\n\n".join(paragraphs) + "\n"
    result = _request(
        tmp_path,
        "sheet.continue_cell",
        _sheet(text, title=title),
        page_id="first",
        cell_id="long",
    )
    pieces = result["pieces"]
    assert len(pieces) > 1
    assert "".join(pieces) == text  # nothing is lost, reordered or rewritten
    assert result["oversized"] == []
    assert all(piece.lstrip().startswith("## Part") for piece in pieces)
    for piece in pieces:
        report = _request(tmp_path, "sheet.measure", _sheet(piece, title=title, fit="none"))
        assert next(item for item in report["cells"] if item["cell"] == "long")["fits"]


@_SMOKE
def test_continue_cell_reports_a_single_block_too_large_for_the_cell(tmp_path):
    giant = "word " * 1500
    text = "Intro paragraph.\n\n" + giant + "\n\nAfter."
    result = _request(
        tmp_path, "sheet.continue_cell", _sheet(text), page_id="first", cell_id="long"
    )
    assert "".join(result["pieces"]) == text
    assert result["oversized"] == [1]
