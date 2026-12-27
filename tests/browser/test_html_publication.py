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


@pytest.mark.parametrize("direction", ["ltr", "rtl"])
def test_cover_art_stays_opposite_the_brand_in_the_standalone_reader(
    component_browser, tmp_path: Path, direction: str
):
    source = tmp_path / "article.md"
    source.write_text("---\ntitle: Folio\n---\n\n# Chapter\n", encoding="utf-8")
    target = tmp_path / "cover.html"
    render_document(PdfOptions(source, target, document_direction=direction, branding="full"))
    with component_browser.new_context(offline=True) as context:
        page = context.new_page()
        page.goto(target.as_uri())
        page.evaluate("document.fonts.ready")
        cover = page.locator(".md2pdf-cover")
        assert cover.get_attribute("dir") == direction
        for width, height in [
            (320, 640),
            (390, 844),
            (640, 360),
            (768, 1024),
            (1280, 800),
            (1920, 1080),
        ]:
            page.set_viewport_size({"width": width, "height": height})
            # The SVG has empty space. Measure its painted paths, not its viewBox.
            left, right, bottom = cover.locator(".md2pdf-cover__decor path").evaluate_all(
                """paths => {
                    const boxes = paths.map(p => p.getBoundingClientRect());
                    return [Math.min(...boxes.map(b => b.left)), Math.max(...boxes.map(b => b.right)),
                            Math.max(...boxes.map(b => b.bottom))];
                }"""
            )
            copy = cover.locator(".md2pdf-cover__brand-copy").bounding_box()
            # The curves span 53% of the width and 26% of the height of an A4 cover.
            assert bottom / (right - left) == pytest.approx(0.26 * 297 / (0.53 * 210), abs=0.002)
            if direction == "rtl":
                assert left == pytest.approx(0, abs=1)
                assert right < copy["x"]
            else:
                assert right == pytest.approx(width, abs=1)
                assert left > copy["x"] + copy["width"]
            assert bottom + 12 <= cover.locator(".md2pdf-cover__eyebrow").bounding_box()["y"]


@pytest.mark.parametrize("direction", ["ltr", "rtl"])
def test_long_brand_stays_clear_of_the_curves_when_printing_html(
    component_browser, tmp_path: Path, direction: str
):
    source = tmp_path / "article.md"
    source.write_text("# Article\n\nBody.\n", encoding="utf-8")
    target = tmp_path / "print.html"
    render_document(
        PdfOptions(
            source,
            target,
            document_direction=direction,
            branding="full",
            brand_name="International Journal of Digital Publishing and the Arts",
        )
    )
    with component_browser.new_context(viewport={"width": 794, "height": 1123}) as context:
        page = context.new_page()
        page.emulate_media(media="print")
        page.goto(target.as_uri())
        page.evaluate("document.fonts.ready")
        cover = page.locator(".md2pdf-cover")
        copy = cover.locator(".md2pdf-cover__brand-copy").bounding_box()
        curve = cover.locator(".md2pdf-cover__decor path").first.bounding_box()
        if direction == "rtl":
            assert copy["x"] > curve["x"] + curve["width"]
        else:
            assert copy["x"] + copy["width"] < curve["x"]
