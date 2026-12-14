"""Exercise the actual standalone publication without allowing script execution."""

from pathlib import Path

import pytest

from mardas_folio.application import render_document
from mardas_folio.render_contracts import PdfOptions

pytestmark = pytest.mark.browser


@pytest.mark.parametrize("kind", ["article", "resume", "sheet", "note"])
def test_standalone_reader(component_browser, tmp_path: Path, kind: str) -> None:
    guides = Path(__file__).resolve().parents[2] / "docs/guides"
    if kind == "resume":
        source = guides / "GUIDE.fa.resume.json"
    elif kind == "sheet":
        source = tmp_path / "example.sheet.json"
        source.write_text(
            '{"type":"mardas-folio-sheet","version":1,"id":"s","pages":['
            '{"id":"p","title":"Navigation only","cells":[{"id":"c","markdown":"Hello"}]}]}',
            encoding="utf-8",
        )
    else:
        source = tmp_path / ("example.md" if kind == "article" else "example.txt")
        source.write_text("# Title\n\n" + "A paragraph.\n\n" * 70, encoding="utf-8")
    target = tmp_path / "reader.html"
    render_document(PdfOptions(source, target, cover=True, mode="dark"))
    with component_browser.new_context(java_script_enabled=False) as context:
        page = context.new_page()
        page.goto(target.as_uri())
        bar = page.locator(".folio-reader")
        cover = page.locator(".md2pdf-cover")
        assert cover.count() == int(kind == "article")
        if kind == "sheet":
            assert "Navigation only" not in page.locator("body").inner_text()
        assert (
            page.locator("body").evaluate("e => getComputedStyle(e).backgroundColor")
            == "rgb(255, 255, 255)"
        )
        for width in (1280, 320):
            page.set_viewport_size({"width": width, "height": 720})
            page.evaluate("window.scrollTo(0, 0)")
            if kind == "article":
                assert cover.bounding_box()["height"] == pytest.approx(720, abs=1)
                page.evaluate("window.scrollTo(0, 860)")
                assert bar.bounding_box()["y"] == pytest.approx(0, abs=1)
            measures = []
            for value in ("narrow", "standard", "wide"):
                bar.locator(f'input[value="{value}"]').check()
                measures.append(
                    page.locator(".folio-reading").evaluate(
                        "e => parseFloat(getComputedStyle(e).width)"
                    )
                )
                assert page.evaluate("document.documentElement.scrollWidth") <= width
            assert measures[0] < measures[1] < measures[2]
            if kind == "resume" and width == 320:
                role = page.locator(".folio-resume-role").bounding_box()
                name = page.locator(".folio-resume h1").bounding_box()
                assert role["y"] >= name["y"] + name["height"] - 1
        switch = bar.get_by_role("switch")
        switch.focus()
        page.keyboard.press("Space")
        assert (
            page.locator("body").evaluate("e => getComputedStyle(e).backgroundColor")
            == "rgb(0, 0, 0)"
        )
        page.emulate_media(media="print")
        assert not bar.is_visible()
