"""The exported HTML publication, opened as a reader would open it."""

from pathlib import Path

import pytest

from mardas_folio.application import render_document
from mardas_folio.render_contracts import PdfOptions
from tests._paths import ROOT

pytestmark = pytest.mark.browser


@pytest.mark.parametrize("guide", ["GUIDE.en.md", "GUIDE.fa.md"])
def test_exported_guides_read_as_web_pages_on_a_phone_and_a_wide_screen(
    component_browser, tmp_path: Path, guide: str
):
    target = tmp_path / "guide.html"
    render_document(PdfOptions(ROOT / "docs" / "guides" / guide, target))
    for width in (390, 1280):
        with component_browser.new_context(viewport={"width": width, "height": 860}) as context:
            page = context.new_page()
            page.goto(target.as_uri(), wait_until="load")
            metrics = page.evaluate(
                """() => {
                  const main = document.querySelector('main.md2pdf-document .folio-reading');
                  const style = getComputedStyle(main);
                  const box = main.getBoundingClientRect();
                  return {
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    start: parseFloat(style.paddingInlineStart),
                    end: parseFloat(style.paddingInlineEnd),
                    left: box.left,
                    right: window.innerWidth - box.right,
                  };
                }"""
            )
            # Nothing widens the page, and the text keeps a margin from the window's edges.
            assert metrics["overflow"] <= 0, (guide, width, metrics)
            assert metrics["start"] >= 16 and metrics["end"] >= 16, (guide, width, metrics)
            assert metrics["left"] >= 0 and metrics["right"] >= 0, (guide, width, metrics)
            if width == 1280:
                # A reading measure, centred, rather than lines the width of the window.
                assert abs(metrics["left"] - metrics["right"]) <= 1, metrics
                assert metrics["left"] > 100, metrics
