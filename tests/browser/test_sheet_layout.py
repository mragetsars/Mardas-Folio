"""Sheet cells laid out by Chromium as the PDF prints them."""

import json
from pathlib import Path

import pytest

from mardas_folio.publishing.sheet_composition import compose_sheet
from mardas_folio.renderer import PdfOptions, build_html
from mardas_folio.sheet import SHEET_TYPE, parse_sheet

pytestmark = pytest.mark.browser


@pytest.mark.parametrize("style", ["modern", "github", "academic"])
def test_headings_follow_their_cells_alignment_and_drop_the_side_marker(
    component_browser, tmp_path: Path, style: str
):
    cells = [
        {
            "id": align,
            "column": index,
            "markdown": f"## {align}\n\nText.",
            "appearance": {"align": align},
        }
        for index, align in enumerate(["start", "center", "end"])
    ]
    sheet = parse_sheet(
        json.dumps(
            {
                "type": SHEET_TYPE,
                "version": 1,
                "id": "aligned",
                "language": "en",
                "layout": {"rows": [1], "columns": [1, 1, 1]},
                "pages": [{"id": "page", "cells": cells}],
            }
        )
    )
    options = PdfOptions(tmp_path / "aligned.sheet.json", tmp_path / "aligned.pdf", style=style)
    html_text = build_html(compose_sheet(sheet, options), options)
    page = component_browser.new_page()
    try:
        page.set_content(html_text, wait_until="load")
        page.emulate_media(media="print")
        headings = page.evaluate(
            """() => Array.from(document.querySelectorAll('.folio-sheet-cell h2')).map(heading => ({
                align: getComputedStyle(heading).textAlign,
                marker: getComputedStyle(heading, '::before').display,
                paragraph: getComputedStyle(heading.parentElement.querySelector('p')).textAlign,
            }))"""
        )
    finally:
        page.close()
    assert [item["align"] for item in headings] == ["start", "center", "end"]
    assert [item["paragraph"] for item in headings] == ["start", "center", "end"]
    # A start-aligned heading keeps the style's own marker; a centred or end one has none.
    assert headings[1]["marker"] == headings[2]["marker"] == "none"
